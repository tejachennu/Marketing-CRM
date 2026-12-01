import 'package:flutter/material.dart';

import '../../data/app_state.dart';
import '../../data/team_access.dart';
import '../../data/team_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';

/// The team in the app (owner, 30 Nov 2026: "admin how assign leads to team and team management ... simple and
/// unique design"): who is on the team, each person's role and what they see, add someone, and who gets new chats and
/// deals in turn. The same server as the website's Team page (/api/teammates, /api/team/auto-assign).
/// Managers set what agents see and how new work is shared; admins also add, remove and change roles.
class TeamMembersScreen extends StatefulWidget {
  const TeamMembersScreen({super.key});
  @override
  State<TeamMembersScreen> createState() => _TeamMembersScreenState();
}

class _TeamMembersScreenState extends State<TeamMembersScreen> {
  List<Map<String, dynamic>>? _team;
  int? _seats;
  Map<String, dynamic>? _share;
  String _error = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    try {
      final results = await Future.wait([
        app.backend.get('/api/teammates', {'organizationId': app.orgId}),
        app.backend.get('/api/team/auto-assign', {'organizationId': app.orgId}).catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      setState(() {
        _team = [for (final p in (results[0]['teammates'] as List? ?? const [])) Map<String, dynamic>.from(p as Map)];
        _seats = (results[0]['seatLimit'] as num?)?.toInt();
        _share = results[1]['settings'] is Map ? Map<String, dynamic>.from(results[1]['settings'] as Map) : null;
        _error = '';
      });
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  Map<String, dynamic>? _meIn(AppState app, List<Map<String, dynamic>> team) {
    final id = '${app.me?['user']?['id'] ?? ''}';
    return team.where((p) => p['id'] == id).firstOrNull;
  }

  /// Managers change what agents see and how work is shared; admins also add, remove and change roles.
  /// An older server sends no `team` flags: fall back to "assign" and "settings".
  bool _canAccess(AppState app) => app.me?['can']?['team'] is bool ? app.can('team') : app.can('assign');
  bool _canManage(AppState app) => app.me?['can']?['teamManage'] is bool ? app.can('teamManage') : app.can('settings');

  String _nameOf(String id) {
    final p = _team?.where((m) => m['id'] == id).firstOrNull;
    return p == null ? 'Someone' : personName(p);
  }

  /// Save a change to one person; the error in words, or null when it was saved. The person's sheet shows the answer
  /// inside itself (a toast would sit behind the sheet).
  Future<String?> _patch(Map<String, dynamic> person, Map<String, dynamic> change) async {
    final app = AppScope.read(context);
    try {
      final data = await app.ask('/api/teammates', {'userId': person['id'], ...change}, method: 'PATCH');
      if (!mounted) return null;
      final updated = data['teammate'] is Map ? Map<String, dynamic>.from(data['teammate'] as Map) : null;
      setState(() {
        final i = _team!.indexWhere((p) => p['id'] == person['id']);
        if (i >= 0 && updated != null) _team![i] = {..._team![i], ...updated};
      });
      return null;
    } catch (e) {
      return '$e';
    }
  }

  Future<void> _remove(Map<String, dynamic> person) async {
    final name = personName(person);
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: Text('Remove $name?'),
        content: Text('$name can no longer sign in. Chats and deals they had stay, with nobody on them until you give them to someone.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Keep')),
          TextButton(onPressed: () => Navigator.pop(d, true), style: TextButton.styleFrom(foregroundColor: Brand.red), child: const Text('Remove')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final app = AppScope.read(context);
    try {
      await app.ask('/api/teammates?userId=${Uri.encodeQueryComponent('${person['id']}')}&organizationId=${Uri.encodeQueryComponent(app.orgId)}', {'userId': person['id']}, method: 'DELETE');
      if (!mounted) return;
      setState(() => _team!.removeWhere((p) => p['id'] == person['id']));
      toast(context, '$name is no longer on the team.');
      _load();
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  Future<void> _add() async {
    final person = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _AddPersonSheet(),
    );
    if (person == null || !mounted) return;
    setState(() => _team = [...?_team, person]);
    // The email may not have gone (the business's mail is not set up): say so, they can send it again from their page
    toast(
      context,
      person['_inviteSent'] == false
          ? '${personName(person)} is added, but the email did not go. Open them and tap Send the invite again.'
          : '${personName(person)} is added. They get an email to set a password.',
    );
    _load();
  }

  Future<void> _openPerson(Map<String, dynamic> person) async {
    final app = AppScope.read(context);
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _PersonSheet(
        person: person,
        me: _meIn(app, _team!),
        team: _team!,
        onPatch: (change) async {
          final error = await _patch(person, change);
          return (person: _team!.firstWhere((p) => p['id'] == person['id'], orElse: () => person), error: error);
        },
        onRemove: () {
          Navigator.pop(context);
          _remove(person);
        },
      ),
    );
    if (mounted) setState(() {});
  }

  Future<void> _editShare(String kind) async {
    final current = readShare(_share?[kind]);
    final people = [for (final p in sortedTeam(_team ?? const [])) if (canTakeWork(p)) p];
    final result = await showModalBottomSheet<({bool on, List<String> members})>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _ShareSheet(kind: kind, current: current, people: people),
    );
    if (result == null || !mounted) return;
    final next = {...?_share, kind: {'on': result.on, 'members': result.members}};
    // The other list may still name someone removed or now set to "only look" (the server refuses the whole save):
    // only people who can take work stay in both
    final able = {for (final p in _team ?? const <Map<String, dynamic>>[]) if (canTakeWork(p)) '${p['id']}'};
    for (final k in ['chats', 'leads']) {
      final share = readShare(next[k]);
      next[k] = {'on': share.on, 'members': [for (final m in share.members) if (able.contains(m)) m]};
    }
    final app = AppScope.read(context);
    try {
      final data = await app.ask('/api/team/auto-assign', {'chats': next['chats'] ?? {'on': false, 'members': []}, 'leads': next['leads'] ?? {'on': false, 'members': []}}, method: 'PUT');
      if (!mounted) return;
      setState(() => _share = data['settings'] is Map ? Map<String, dynamic>.from(data['settings'] as Map) : next);
      toast(context, result.on ? 'Saved. New ${kind == 'chats' ? 'chats' : 'deals'} now go in turn.' : 'Saved. New ${kind == 'chats' ? 'chats' : 'deals'} are given by hand.');
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final team = _team;
    final canAccess = _canAccess(app);
    final canManage = _canManage(app);
    final full = team != null && _seats != null && team.length >= _seats!;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: const Text('Team')),
      floatingActionButton: canManage && team != null
          ? FloatingActionButton.extended(
              onPressed: full ? () => toast(context, 'Your plan has room for $_seats people. Remove someone or upgrade to add more.') : _add,
              icon: const Icon(Icons.person_add_alt),
              label: const Text('Add person'),
            )
          : null,
      body: team == null
          ? (_error.isNotEmpty
                ? EmptyState(icon: Icons.cloud_off, title: 'Could not load the team', text: _error, action: FilledButton(onPressed: _load, child: const Text('Try again')))
                : const Center(child: CircularProgressIndicator()))
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.only(bottom: 96),
                children: [
                  _Header(team: team, seats: _seats),
                  const _Label('People'),
                  for (final p in sortedTeam(team))
                    _PersonRow(person: p, me: '${app.me?['user']?['id'] ?? ''}', onTap: () => _openPerson(p)),
                  if (_share != null) ...[
                    const SizedBox(height: 8),
                    const _Label('New work goes to'),
                    for (final (kind, title, icon) in [('chats', 'New WhatsApp chats', Icons.chat_bubble_outline), ('leads', 'New deals', Icons.trending_up)])
                      ListTile(
                        leading: Icon(icon, color: Brand.textSoft),
                        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(shareLine(readShare(_share![kind]), _nameOf)),
                        trailing: canAccess ? const Icon(Icons.chevron_right, color: Brand.faint) : null,
                        onTap: canAccess ? () => _editShare(kind) : null,
                      ),
                    const Padding(
                      padding: EdgeInsets.fromLTRB(16, 0, 16, 8),
                      child: Text(
                        'A customer who already has an open deal goes to that deal\'s owner, so one person keeps the whole story.',
                        style: TextStyle(fontSize: 12.5, color: Brand.muted),
                      ),
                    ),
                  ],
                  const SizedBox(height: 4),
                  ListTile(
                    leading: const Icon(Icons.help_outline, color: Brand.textSoft),
                    title: const Text('What each role can do'),
                    onTap: () => showModalBottomSheet<void>(context: context, showDragHandle: true, builder: (_) => const _RolesSheet()),
                  ),
                ],
              ),
            ),
    );
  }
}

/// Overlapping pictures of the team, how many people and how much room the plan has.
class _Header extends StatelessWidget {
  const _Header({required this.team, required this.seats});
  final List<Map<String, dynamic>> team;
  final int? seats;
  @override
  Widget build(BuildContext context) {
    final shown = sortedTeam(team).take(5).toList();
    final waiting = team.where((p) => p['invite_pending'] == true).length;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
      child: Row(
        children: [
          SizedBox(
            width: 28.0 * shown.length + 16,
            height: 44,
            child: Stack(
              children: [
                for (var i = 0; i < shown.length; i++)
                  Positioned(
                    left: 28.0 * i,
                    child: Container(
                      decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
                      child: Avatar(personName(shown[i]), size: 40),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${team.length} ${team.length == 1 ? 'person' : 'people'}', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                Text(
                  [if (seats != null) team.length >= seats! ? 'Your plan is full ($seats)' : 'Room for ${seats! - team.length} more', if (waiting > 0) '$waiting not signed in yet'].join(' · '),
                  style: const TextStyle(color: Brand.muted, fontSize: 13),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Label extends StatelessWidget {
  const _Label(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
    child: Text(text, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: Brand.blue)),
  );
}

class _PersonRow extends StatelessWidget {
  const _PersonRow({required this.person, required this.me, required this.onTap});
  final Map<String, dynamic> person;
  final String me;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final name = personName(person);
    final pending = person['invite_pending'] == true;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
        child: Row(
          children: [
            Avatar(name, size: 44),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(child: Text(person['id'] == me ? '$name (you)' : name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
                      const SizedBox(width: 8),
                      Text(roleLabel(person), style: const TextStyle(fontSize: 12.5, color: Brand.muted, fontWeight: FontWeight.w600)),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    pending ? 'Invite sent · not signed in yet' : _short(person),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 13.5, color: pending ? Brand.blue : Brand.muted),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  static String _short(Map person) {
    if (isViewer(person)) return 'Sees everything, changes nothing';
    if (!isAgent(person)) return 'Sees every chat and deal';
    final chats = seesAllChats(person);
    final leads = seesAllLeads(person);
    final what = chats && leads ? 'Sees every chat and deal' : chats ? 'Every chat, only their deals' : leads ? 'Only their chats, every deal' : 'Only the chats and deals given to them';
    return viewOnly(person) ? '$what · view only' : what;
  }
}

/// One person: role, what they see, invite again, remove. Changes are saved at once.
class _PersonSheet extends StatefulWidget {
  const _PersonSheet({required this.person, required this.me, required this.team, required this.onPatch, required this.onRemove});
  final Map<String, dynamic> person;
  final Map<String, dynamic>? me;
  final List<Map<String, dynamic>> team;
  final Future<({Map<String, dynamic> person, String? error})> Function(Map<String, dynamic> change) onPatch;
  final VoidCallback onRemove;
  @override
  State<_PersonSheet> createState() => _PersonSheetState();
}

class _PersonSheetState extends State<_PersonSheet> {
  late Map<String, dynamic> _p = widget.person;
  bool _busy = false;

  /// What happened to the last change, shown at the top of the sheet: saved (green) or why not (red)
  String? _note;
  bool _noteBad = false;

  void _say(String text, {bool bad = false}) => setState(() {
    _note = text;
    _noteBad = bad;
  });

  /// The connector(s) switched on for this business: their switches show for each agent
  List<String> _connectorsInUse(BuildContext context) {
    final app = AppScope.of(context);
    return [if (app.pipelineOn) 'pipeline', if (app.frontDeskOn) 'salon', if (app.storeOn) 'ecommerce'];
  }

  Future<void> _save(Map<String, dynamic> change, String done) async {
    setState(() {
      _busy = true;
      _note = null;
    });
    final answer = await widget.onPatch(change);
    if (mounted) {
      setState(() {
        _p = answer.person;
        _busy = false;
        _note = answer.error ?? done;
        _noteBad = answer.error != null;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final name = personName(_p);
    final admins = adminCount(widget.team);
    final roleRefusal = teamChangeRefusal(widget.me, _p, role: assignableRole(_p), adminCount: admins);
    final accessRefusal = teamChangeRefusal(widget.me, _p, access: true, adminCount: admins);
    final removeRefusal = teamChangeRefusal(widget.me, _p, remove: true, adminCount: admins);
    final canRole = roleRefusal == null || roleRefusal.startsWith('A business needs');
    final self = widget.me?['id'] == _p['id'];

    // The label above, the two choices across the whole width (fits a 320px phone with large text)
    Widget twoWay(String label, String a, String b, bool second, ValueChanged<bool> onChanged) => Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
          const SizedBox(height: 6),
          SegmentedButton<bool>(
            showSelectedIcon: false,
            segments: [ButtonSegment(value: false, label: Text(a, maxLines: 1, overflow: TextOverflow.ellipsis)), ButtonSegment(value: true, label: Text(b, maxLines: 1, overflow: TextOverflow.ellipsis))],
            selected: {second},
            onSelectionChanged: _busy ? null : (v) => onChanged(v.first),
          ),
        ],
      ),
    );

    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.88),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          children: [
            Row(
              children: [
                Avatar(name, size: 52),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(self ? '$name (you)' : name, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
                      Text('${_p['email'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Brand.muted)),
                    ],
                  ),
                ),
              ],
            ),
            if (_note != null)
              Container(
                margin: const EdgeInsets.only(top: 12),
                padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
                decoration: BoxDecoration(color: _noteBad ? Brand.redSoft : Brand.bubble, borderRadius: BorderRadius.circular(10)),
                child: Row(
                  children: [
                    Icon(_noteBad ? Icons.error_outline : Icons.check_circle_outline, size: 20, color: _noteBad ? Brand.red : Brand.blue),
                    const SizedBox(width: 8),
                    Expanded(child: Text(_note!, style: TextStyle(color: _noteBad ? Brand.red : Brand.navy, fontWeight: FontWeight.w600))),
                  ],
                ),
              ),
            if (_p['invite_pending'] == true) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  const Expanded(child: Text('Has not set a password yet.', style: TextStyle(color: Brand.muted))),
                  if (widget.me != null && isAdmin(widget.me))
                    TextButton(onPressed: _busy ? null : () => _save({'resendInvite': true}, 'Invite sent again to ${_p['email']}.'), child: const Text('Send again')),
                ],
              ),
            ],
            const SizedBox(height: 16),
            const Text('Role', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: Brand.blue)),
            const SizedBox(height: 4),
            if (!canRole || isOwner(_p))
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Text(
                  isOwner(_p) ? 'Owner · made this business. Always has everything.' : '${roleLabel(_p)} · ${teamRoles.firstWhere((r) => r.$1 == assignableRole(_p), orElse: () => teamRoles.first).$3}',
                  style: const TextStyle(color: Brand.textSoft),
                ),
              )
            else
              RadioGroup<String>(
                groupValue: assignableRole(_p),
                onChanged: (v) {
                  if (v == null || _busy || v == assignableRole(_p)) return;
                  final refusal = teamChangeRefusal(widget.me, _p, role: v, adminCount: admins);
                  if (refusal != null) return _say(refusal, bad: true);
                  final label = teamRoles.firstWhere((r) => r.$1 == v).$2;
                  _save({'role': v}, '$name is now ${label == 'Admin' || label == 'Agent' ? 'an' : 'a'} $label.');
                },
                child: Column(
                  children: [
                    for (final (value, label, text) in teamRoles)
                      RadioListTile<String>(
                        value: value,
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        title: Text(label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
                        subtitle: Text(text),
                      ),
                  ],
                ),
              ),
            if (isAgent(_p)) ...[
              const SizedBox(height: 14),
              const Text('What they see', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: Brand.blue)),
              const SizedBox(height: 8),
              if (accessRefusal != null)
                Text(accessRefusal, style: const TextStyle(color: Brand.muted))
              else ...[
                twoWay('Chats they see', 'Only theirs', 'All chats', seesAllChats(_p), (all) => _save({'seeAllChats': all}, all ? '$name now sees every chat.' : '$name now sees only the chats given to them.')),
                twoWay('Deals they see', 'Only theirs', 'All deals', seesAllLeads(_p), (all) => _save({'seeAllLeads': all}, all ? '$name now sees every deal.' : '$name now sees only the deals given to them.')),
                twoWay('What they can do', 'Reply and change', 'Only look', _p['read_only'] == true, (look) => _save({'readOnly': look}, look ? '$name can now only look.' : '$name can reply and change things again.')),
                const Text('"Only theirs" means what is given to them, by hand or in turn.', style: TextStyle(fontSize: 12.5, color: Brand.muted)),
                // What they may do in the connector in use (server: lib/team-permissions.ts)
                for (final connector in _connectorsInUse(context)) ...[
                  const SizedBox(height: 16),
                  Text('What they can do in ${connectorTeamTitles[connector]}', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: Brand.blue)),
                  for (final item in switchesFor(connector))
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(item.label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
                      subtitle: Text(
                        _p['read_only'] == true && !item.view
                            ? '${item.help} Off while they can only look.'
                            : personSet(_p, item.key)
                            ? item.help
                            : '${item.help} (Standard for agents: ${item.agentDefault ? 'on' : 'off'})',
                      ),
                      value: personHas(_p, item.key),
                      onChanged: _busy || (_p['read_only'] == true && !item.view)
                          ? null
                          : (on) => _save({
                              'access': {item.key: on},
                            }, on ? '$name can now: ${item.label.toLowerCase()}.' : '$name can no longer: ${item.label.toLowerCase()}.'),
                    ),
                ],
              ],
            ],
            if (removeRefusal == null) ...[
              const SizedBox(height: 18),
              const Divider(height: 1),
              TextButton.icon(
                onPressed: _busy ? null : widget.onRemove,
                style: TextButton.styleFrom(foregroundColor: Brand.red, alignment: Alignment.centerLeft, padding: const EdgeInsets.symmetric(vertical: 14)),
                icon: const Icon(Icons.person_remove_outlined),
                label: const Text('Remove from the team'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Add someone: name, email, role. They get an email to set a password.
class _AddPersonSheet extends StatefulWidget {
  const _AddPersonSheet();
  @override
  State<_AddPersonSheet> createState() => _AddPersonSheetState();
}

class _AddPersonSheetState extends State<_AddPersonSheet> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  String _role = 'sales_employee';
  bool _saving = false;
  String _error = '';

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final name = _name.text.trim();
    final email = _email.text.trim().toLowerCase();
    if (name.isEmpty) return setState(() => _error = 'Type their name.');
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) return setState(() => _error = 'Type their email, like ravi@gmail.com.');
    setState(() {
      _saving = true;
      _error = '';
    });
    try {
      final data = await AppScope.read(context).ask('/api/teammates', {'fullName': name, 'email': email, 'role': _role});
      if (!mounted) return;
      final person = Map<String, dynamic>.from(data['teammate'] as Map? ?? {'id': email, 'full_name': name, 'email': email, 'role': _role});
      Navigator.pop(context, {...person, 'invite_pending': true, '_inviteSent': data['inviteSent'] != false});
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
    child: SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.9),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          children: [
            const Text('Add a person', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
            const SizedBox(height: 4),
            const Text('They get an email to set a password, then sign in on this app or the website.', style: TextStyle(color: Brand.muted)),
            const SizedBox(height: 14),
            TextField(controller: _name, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Name')),
            const SizedBox(height: 10),
            TextField(controller: _email, keyboardType: TextInputType.emailAddress, autocorrect: false, decoration: const InputDecoration(labelText: 'Email')),
            const SizedBox(height: 12),
            RadioGroup<String>(
              groupValue: _role,
              onChanged: (v) => setState(() => _role = v ?? _role),
              child: Column(
                children: [
                  for (final (value, label, text) in teamRoles)
                    RadioListTile<String>(
                      value: value,
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      title: Text(label, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
                      subtitle: Text(text),
                    ),
                ],
              ),
            ),
            if (_error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_error, style: const TextStyle(color: Brand.red, fontWeight: FontWeight.w600))),
            const SizedBox(height: 12),
            FilledButton(onPressed: _saving ? null : _send, child: Text(_saving ? 'Sending…' : 'Send the invite')),
          ],
        ),
      ),
    ),
  );
}

/// New chats or deals in turn: on or off, and who takes part.
class _ShareSheet extends StatefulWidget {
  const _ShareSheet({required this.kind, required this.current, required this.people});
  final String kind;
  final ({bool on, List<String> members}) current;
  final List<Map<String, dynamic>> people;
  @override
  State<_ShareSheet> createState() => _ShareSheetState();
}

class _ShareSheetState extends State<_ShareSheet> {
  late bool _on = widget.current.on;
  late final Set<String> _members = {...widget.current.members};
  String? _error;

  @override
  Widget build(BuildContext context) {
    final what = widget.kind == 'chats' ? 'chats' : 'deals';
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.85),
        child: ListView(
          shrinkWrap: true,
          children: [
            SwitchListTile(
              value: _on,
              onChanged: (v) => setState(() => _on = v),
              title: Text('Share new $what in turn', style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(_on ? 'One by one to the people ticked below.' : 'Off: new $what wait for someone to give them out.'),
            ),
            if (_on) ...[
              const Divider(height: 1),
              for (final p in widget.people)
                CheckboxListTile(
                  value: _members.contains(p['id']),
                  onChanged: (v) => setState(() {
                    v == true ? _members.add('${p['id']}') : _members.remove(p['id']);
                    _error = null;
                  }),
                  secondary: Avatar(personName(p), size: 36),
                  title: Text(personName(p)),
                  subtitle: Text(roleLabel(p)),
                ),
            ],
            if (_error != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                child: Text(_error!, style: const TextStyle(color: Brand.red, fontWeight: FontWeight.w600)),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
              child: FilledButton(
                onPressed: () {
                  if (_on && _members.isEmpty) return setState(() => _error = 'Tick at least one person.');
                  // Kept in the team's order
                  final order = [for (final p in widget.people) '${p['id']}'].where(_members.contains).toList();
                  Navigator.pop(context, (on: _on, members: order));
                },
                child: const Text('Save'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _RolesSheet extends StatelessWidget {
  const _RolesSheet();
  @override
  Widget build(BuildContext context) => SafeArea(
    child: ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
      children: [
        const Text('What each role can do', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        const _RoleLine('Owner', 'Made this business. Everything, and cannot be removed.'),
        for (final (_, label, text) in teamRoles) _RoleLine(label, text),
        const SizedBox(height: 6),
        const Text('Agents can be allowed to see every chat or every deal, or to only look.', style: TextStyle(color: Brand.muted, fontSize: 13)),
      ],
    ),
  );
}

class _RoleLine extends StatelessWidget {
  const _RoleLine(this.role, this.text);
  final String role;
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Text.rich(TextSpan(children: [TextSpan(text: '$role  ', style: const TextStyle(fontWeight: FontWeight.w700)), TextSpan(text: text, style: const TextStyle(color: Brand.textSoft))])),
  );
}
