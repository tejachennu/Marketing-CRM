import 'package:flutter/material.dart';

import '../../data/app_state.dart';
import '../../data/pipeline_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import 'deal_screen.dart';
import 'new_deal_screen.dart';
import 'pipeline_parts.dart';

/// The Sales Pipeline in the app (owner, 30 Nov 2026: "mobile app lo kuda sales pipeline manchi strong ga vundali in the
/// sense of team members chat assigning"): Board (by stage), List (search, pick many and give them to someone),
/// Follow-ups (deals and tasks due, done in a tap) and Team (each person's deals, follow-ups due, wins and chats; give a
/// person's deals to someone else; give out deals nobody has). Deals given to someone take the customer's chat along.
class PipelineScreen extends StatefulWidget {
  const PipelineScreen({super.key, this.asTab = false, this.initialView = 0});
  final bool asTab;

  /// 0 Board, 1 List, 2 Follow-ups, 3 Team.
  final int initialView;
  @override
  State<PipelineScreen> createState() => _PipelineScreenState();
}

class _PipelineScreenState extends State<PipelineScreen> {
  late int _view = widget.initialView;

  /// Whose deals: '' everyone, 'me', 'none' or a teammate's id (people who see every deal).
  String _owner = '';
  String? _stage;

  // List
  String _status = 'active';
  String _query = '';
  List<Map<String, dynamic>>? _list;
  bool _listMore = false;
  bool _listLoading = false;
  int _listAsk = 0;
  Set<String>? _picked;

  // Team
  Map<String, dynamic>? _team;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      // The view's own list at once (not after the rest is up to date)
      if (_view == 1) _loadList();
      if (_view == 3) _loadTeam();
      _refresh(views: false);
    });
  }

  Future<void> _refresh({bool views = true}) async {
    final app = AppScope.read(context);
    await Future.wait([
      app.load('pipeline', '/api/pipeline', force: true),
      app.load('pipeline_deals', '/api/pipeline/leads', query: const {'status': 'active', 'limit': '500'}, force: true),
      app.load('pipeline_tasks', '/api/pipeline/tasks', query: const {'status': 'open'}, force: true),
    ]);
    if (!mounted || !views) return;
    if (_view == 1) _loadList();
    if (_view == 3) _loadTeam();
  }

  List<Map<String, dynamic>> _deals(AppState app) => [for (final d in (app.cached('pipeline_deals')?['leads'] as List? ?? const [])) Map<String, dynamic>.from(d as Map)];
  List<Map<String, dynamic>> _tasks(AppState app) => [for (final t in (app.cached('pipeline_tasks')?['tasks'] as List? ?? const [])) Map<String, dynamic>.from(t as Map)];

  Future<void> _loadList({bool more = false}) async {
    final app = AppScope.read(context);
    final ask = ++_listAsk;
    setState(() => _listLoading = true);
    try {
      final data = await app.backend.get('/api/pipeline/leads', {
        'organizationId': app.orgId,
        'status': _status,
        'limit': '50',
        if (_owner.isNotEmpty) 'owner': _owner,
        if (_query.trim().isNotEmpty) 'q': _query.trim(),
        if (more) 'offset': '${_list?.length ?? 0}',
      });
      if (!mounted || ask != _listAsk) return;
      final rows = [for (final d in (data['leads'] as List? ?? const [])) Map<String, dynamic>.from(d as Map)];
      setState(() {
        _list = more ? [...?_list, ...rows] : rows;
        _listMore = data['hasMore'] == true;
      });
    } catch (e) {
      if (mounted && ask == _listAsk) toast(context, '$e');
    } finally {
      if (mounted && ask == _listAsk) setState(() => _listLoading = false);
    }
  }

  Future<void> _loadTeam() async {
    final app = AppScope.read(context);
    try {
      final data = await app.backend.get('/api/pipeline/team', {'organizationId': app.orgId});
      if (mounted) setState(() => _team = data);
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  void _go(int view, {String? owner}) {
    setState(() {
      _view = view;
      if (owner != null) _owner = owner;
      _picked = null;
    });
    if (view == 1) _loadList();
    if (view == 3) _loadTeam();
  }

  Future<void> _open(Map<String, dynamic> deal) async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => DealScreen(dealId: '${deal['id']}', preview: deal)));
    if (mounted) _refresh();
  }

  Future<void> _newDeal() async {
    final made = await Navigator.push<Map<String, dynamic>>(context, MaterialPageRoute(builder: (_) => const NewDealScreen()));
    if (made != null && mounted) {
      await _refresh();
      if (mounted) _open(made);
    }
  }

  /// Give deals to someone (with their chats when asked). [ids] at most 200.
  Future<void> _give(List<String> ids, {String title = 'Give to', Set<String> leaveOut = const {}}) async {
    if (ids.isEmpty) return toast(context, 'No deals to give.');
    final app = AppScope.read(context);
    final boot = PipelineBoot.of(app);
    final counts = <String, int>{};
    for (final d in _deals(app)) {
      final id = '${d['assigned_to'] ?? ''}';
      if (id.isNotEmpty) counts[id] = (counts[id] ?? 0) + 1;
    }
    final choice = await pickPerson(context, boot: boot, title: title, current: '', leaveOut: leaveOut, openDeals: counts);
    if (choice == null || !mounted) return;
    try {
      final data = await app.ask('/api/pipeline/leads/assign', {'ids': ids.take(200).toList(), 'assignedTo': choice.to, 'withChat': choice.withChat});
      if (!mounted) return;
      final moved = (data['moved'] as num?)?.toInt() ?? 0;
      final chats = (data['chats'] as num?)?.toInt() ?? 0;
      final name = choice.to == null ? 'nobody' : boot.who(choice.to);
      toast(context, moved == 0 && chats == 0 ? 'Nothing changed: they were already with $name.' : '${moved == 1 ? '1 deal' : '$moved deals'} given to $name${chats > 0 ? ', with ${chats == 1 ? 'the chat' : '$chats chats'}' : ''}.');
      setState(() => _picked = null);
      await _refresh();
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  // ── Follow-ups: done / snooze / tick ──

  Future<void> _done(Map<String, dynamic> deal) async {
    final note = TextEditingController();
    var next = '3days';
    final go = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheet) => StatefulBuilder(
        builder: (sheet, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + MediaQuery.viewInsetsOf(sheet).bottom),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Followed up with ${dealCustomer(deal)}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              const SizedBox(height: 12),
              TextField(controller: note, maxLength: 500, minLines: 1, maxLines: 3, decoration: const InputDecoration(labelText: 'What happened? (not a must)')),
              const SizedBox(height: 4),
              const Text('Next follow-up', style: TextStyle(fontWeight: FontWeight.w600)),
              const SizedBox(height: 6),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final (id, label) in [...followPresets.where((p) => p.$1 != 'today'), ('none', 'No more')])
                    ChoiceChip(label: Text(label), selected: next == id, onSelected: (_) => setSheet(() => next = id)),
                ],
              ),
              const SizedBox(height: 16),
              FilledButton(onPressed: () => Navigator.pop(sheet, true), child: const Text('Save')),
            ],
          ),
        ),
      ),
    );
    final text = note.text.trim();
    note.dispose();
    if (go != true || !mounted) return;
    final app = AppScope.read(context);
    try {
      await app.ask('/api/pipeline/leads/${deal['id']}/activities', {
        'type': 'call',
        'content': text.isEmpty ? 'Followed up' : text,
        'next_follow_up_at': next == 'none' ? null : followUpPreset(next, DateTime.now()).toIso8601String(),
      });
      if (mounted) toast(context, next == 'none' ? 'Done. No next follow-up.' : 'Done. Next follow-up set.');
      await _refresh();
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  Future<void> _snooze(Map<String, dynamic> deal) async {
    final id = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(padding: EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text('Move the follow-up to', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700))),
            for (final (pid, label) in followPresets) ListTile(title: Text(label), onTap: () => Navigator.pop(sheet, pid)),
          ],
        ),
      ),
    );
    if (id == null || !mounted) return;
    final app = AppScope.read(context);
    try {
      await app.ask('/api/pipeline/leads/${deal['id']}', {'next_follow_up_at': followUpPreset(id, DateTime.now()).toIso8601String()}, method: 'PATCH');
      if (mounted) toast(context, 'Follow-up moved.');
      await _refresh();
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  Future<void> _tick(Map<String, dynamic> task) async {
    final app = AppScope.read(context);
    try {
      await app.ask('/api/pipeline/tasks', {'taskId': task['id'], 'done': task['done_at'] == null}, method: 'PATCH');
      if (mounted) toast(context, 'Done. Well done!');
      await app.load('pipeline_tasks', '/api/pipeline/tasks', query: const {'status': 'open'}, force: true);
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final boot = PipelineBoot.of(app);
    final all = _deals(app);
    final deals = boot.seeAll ? dealsOf(all, _owner, boot.me) : all;
    final tasks = _tasks(app);
    final myTasks = boot.seeAll ? (switch (_owner) { '' => tasks, 'me' => tasks.where((t) => '${t['assigned_to']}' == boot.me).toList(), 'none' => <Map<String, dynamic>>[], _ => tasks.where((t) => '${t['assigned_to']}' == _owner).toList() }) : tasks;
    final now = DateTime.now();
    final due = dueCount(deals, myTasks, now);
    final overdue = deals.where((d) => followUpState(d['next_follow_up_at'] as String?, now) == 'overdue').length;
    final openValue = deals.fold<num>(0, (sum, d) => sum + dealValue(d));
    final loading = app.isLoading('pipeline_deals');
    final picking = _picked != null;

    Widget tile(String label, String value, String hint, IconData icon, VoidCallback onTap, {bool alert = false}) => Expanded(
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(14), border: Border.all(color: alert ? const Color(0xFFF3C7C7) : Brand.line)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [Icon(icon, size: 14, color: Brand.muted), const SizedBox(width: 4), Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, color: Brand.muted, fontWeight: FontWeight.w600)))]),
                const SizedBox(height: 2),
                FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(value, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w700, color: alert ? Brand.red : Brand.text))),
                Text(hint, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: Brand.faint)),
              ],
            ),
          ),
        ),
      ),
    );

    final ownerChips = boot.seeAll && _view != 3
        ? FilterChips(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
            children: [
              for (final (id, label) in [('', 'Everyone'), ('me', 'Mine'), ('none', 'No owner'), for (final m in boot.team.where((m) => m['id'] != boot.me)) ('${m['id']}', '${m['full_name'] ?? m['email']}')])
                ChoiceChip(
                  label: Text(label),
                  avatar: id.isEmpty || id == 'none' || id == 'me' ? null : Avatar(label, size: 18),
                  selected: _owner == id,
                  onSelected: (_) {
                    setState(() => _owner = id);
                    if (_view == 1) _loadList();
                  },
                ),
            ],
          )
        : const SizedBox.shrink();

    return Scaffold(
      backgroundColor: Brand.page,
      appBar: AppBar(
        automaticallyImplyLeading: !widget.asTab,
        title: Text(picking ? '${_picked!.length} picked' : 'Deals'),
        leading: picking ? IconButton(onPressed: () => setState(() => _picked = null), icon: const Icon(Icons.close), tooltip: 'Stop picking') : null,
        actions: [
          if (picking && boot.canAssign)
            TextButton.icon(
              onPressed: _picked!.isEmpty ? null : () => _give(_picked!.toList()),
              icon: const Icon(Icons.person_add_alt),
              label: const Text('Give to'),
            ),
          if (!picking) IconButton(onPressed: _refresh, icon: const Icon(Icons.refresh), tooltip: 'Bring up to date'),
        ],
      ),
      floatingActionButton: boot.canWrite && !picking
          ? FloatingActionButton.extended(onPressed: _newDeal, icon: const Icon(Icons.add), label: const Text('New deal'))
          : null,
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: CustomScrollView(
          slivers: [
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                child: Row(
                  children: [
                    tile('Open', dealMoney(openValue, short: true), '${deals.length} deal${deals.length == 1 ? '' : 's'}', Icons.account_balance_wallet_outlined, () => _go(1)),
                    const SizedBox(width: 8),
                    tile('Due', '$due', overdue > 0 ? '$overdue overdue' : 'today', Icons.alarm, () => _go(2), alert: overdue > 0),
                    const SizedBox(width: 8),
                    tile('Team', '${boot.team.length}', boot.seeAll ? 'who has what' : 'your work', Icons.groups_outlined, () => _go(3)),
                  ],
                ),
              ),
            ),
            SliverToBoxAdapter(
              child: FilterChips(
                children: [
                  for (final (i, label, icon) in [(0, 'Board', Icons.view_kanban_outlined), (1, 'List', Icons.list), (2, 'Follow-ups', Icons.alarm), (3, 'Team', Icons.groups_outlined)])
                    ChoiceChip(
                      avatar: Icon(icon, size: 16),
                      label: Text(i == 2 && due > 0 ? '$label · $due' : label),
                      selected: _view == i,
                      onSelected: (_) => _go(i),
                    ),
                ],
              ),
            ),
            SliverToBoxAdapter(child: ownerChips),
            if (loading && all.isEmpty)
              const SliverFillRemaining(hasScrollBody: false, child: Center(child: CircularProgressIndicator()))
            else
              ...switch (_view) {
                1 => _listView(boot),
                2 => _followView(boot, deals, myTasks, now),
                3 => _teamView(boot, all),
                _ => _boardView(boot, deals),
              },
            const SliverToBoxAdapter(child: SizedBox(height: 96)),
          ],
        ),
      ),
    );
  }

  // ── Board: a row of stages, the picked stage's deals ──

  List<Widget> _boardView(PipelineBoot boot, List<Map<String, dynamic>> deals) {
    if (boot.stages.isEmpty) {
      return [const SliverToBoxAdapter(child: EmptyState(icon: Icons.view_kanban_outlined, title: 'No stages yet', text: 'Set your deal stages on the website: Sales Pipeline → Stages.'))];
    }
    final stage = boot.stages.any((s) => s['id'] == _stage) ? _stage! : '${boot.stages.first['id']}';
    final list = dealsInStage(deals, stage);
    return [
      SliverToBoxAdapter(
        child: FilterChips(
          padding: const EdgeInsets.fromLTRB(16, 2, 16, 8),
          children: [
            for (final s in boot.stages)
              () {
                final inStage = deals.where((d) => d['pipeline_stage_id'] == s['id']).toList();
                final value = inStage.fold<num>(0, (sum, d) => sum + dealValue(d));
                return ChoiceChip(
                  label: Text('${s['name']} · ${inStage.length}${value > 0 ? ' · ${dealMoney(value, short: true)}' : ''}'),
                  selected: stage == s['id'],
                  onSelected: (_) => setState(() => _stage = '${s['id']}'),
                );
              }(),
          ],
        ),
      ),
      if (list.isEmpty)
        SliverToBoxAdapter(child: EmptyState(icon: Icons.inbox_outlined, title: 'No deals in ${boot.stageName(stage)}', text: _owner.isEmpty ? 'Deals moved here show up in this list.' : 'Nothing here for this person.'))
      else
        SliverList.builder(
          itemCount: list.length,
          itemBuilder: (_, i) => DealRow(
            deal: list[i],
            boot: boot,
            onTap: () => _open(list[i]),
            trailing: boot.canWrite
                ? IconButton(
                    tooltip: 'Move to another stage',
                    icon: const Icon(Icons.drive_file_move_outline, color: Brand.muted),
                    onPressed: () async {
                      final to = await pickStage(context, boot, list[i]['pipeline_stage_id']);
                      if (to == null || to == list[i]['pipeline_stage_id'] || !mounted) return;
                      try {
                        await AppScope.read(context).ask('/api/pipeline/leads/${list[i]['id']}', {'pipeline_stage_id': to}, method: 'PATCH');
                        if (mounted) toast(context, 'Moved to ${boot.stageName(to)}.');
                        await _refresh();
                      } catch (e) {
                        if (mounted) toast(context, '$e');
                      }
                    },
                  )
                : null,
          ),
        ),
    ];
  }

  // ── List: search, open / won / lost, pick many to give out ──

  List<Widget> _listView(PipelineBoot boot) {
    final list = _list;
    return [
      SliverToBoxAdapter(child: SearchField(hint: 'Search deal, customer or number', padding: const EdgeInsets.fromLTRB(16, 0, 16, 4), onChanged: (v) {
        _query = v;
        _loadList();
      })),
      SliverToBoxAdapter(
        child: FilterChips(
          children: [
            for (final (id, label) in [('active', 'Open'), ('won', 'Won'), ('lost', 'Lost'), ('on_hold', 'On hold'), ('all', 'All')])
              ChoiceChip(label: Text(label), selected: _status == id, onSelected: (_) {
                setState(() => _status = id);
                _loadList();
              }),
          ],
        ),
      ),
      if (boot.canAssign && _picked == null && (list?.isNotEmpty ?? false))
        const SliverToBoxAdapter(
          child: Padding(
            padding: EdgeInsets.fromLTRB(16, 0, 16, 6),
            child: Text('Press and hold a deal to pick several and give them to someone.', style: TextStyle(fontSize: 12.5, color: Brand.muted)),
          ),
        ),
      if (list == null)
        const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())))
      else if (list.isEmpty)
        const SliverToBoxAdapter(child: EmptyState(icon: Icons.search_off, title: 'No deals found', text: 'Try other words, or another status.'))
      else ...[
        SliverList.builder(
          itemCount: list.length,
          itemBuilder: (context, i) {
            final d = list[i];
            final id = '${d['id']}';
            return DealRow(
              deal: d,
              boot: boot,
              showStage: true,
              picked: _picked?.contains(id),
              onTap: () {
                if (_picked != null) {
                  setState(() => _picked!.contains(id) ? _picked!.remove(id) : _picked!.add(id));
                } else {
                  _open(d);
                }
              },
              onLongPress: boot.canAssign ? () => setState(() => (_picked ??= <String>{}).add(id)) : null,
            );
          },
        ),
        if (_listMore)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: OutlinedButton(onPressed: _listLoading ? null : () => _loadList(more: true), child: Text(_listLoading ? 'Loading…' : 'Load more')),
            ),
          ),
      ],
    ];
  }

  // ── Follow-ups: deals and tasks by when they are due ──

  List<Widget> _followView(PipelineBoot boot, List<Map<String, dynamic>> deals, List<Map<String, dynamic>> tasks, DateTime now) {
    final groups = <String, List<(String, Map<String, dynamic>)>>{};
    for (final d in deals) {
      final state = followUpState(d['next_follow_up_at'] as String?, now);
      if (state != 'none') (groups[state] ??= []).add(('deal', d));
    }
    for (final t in tasks.where((t) => t['done_at'] == null)) {
      final state = followUpState(t['due_at'] as String?, now);
      (groups[state == 'none' ? 'notime' : state] ??= []).add(('task', t));
    }
    for (final list in groups.values) {
      list.sort((a, b) => '${a.$2[a.$1 == 'deal' ? 'next_follow_up_at' : 'due_at'] ?? '~'}'.compareTo('${b.$2[b.$1 == 'deal' ? 'next_follow_up_at' : 'due_at'] ?? '~'}'));
    }
    final noFollow = deals.where((d) => d['next_follow_up_at'] == null).length;
    const titles = {'overdue': 'Overdue', 'today': 'Today', 'tomorrow': 'Tomorrow', 'later': 'Later', 'notime': 'Tasks with no time'};
    if (groups.isEmpty) {
      return [SliverToBoxAdapter(child: EmptyState(icon: Icons.check_circle_outline, title: 'Nothing due', text: noFollow > 0 ? '$noFollow open deal${noFollow == 1 ? ' has' : 's have'} no follow-up set. Open one to set it.' : 'You are on top of your follow-ups.'))];
    }
    return [
      for (final key in titles.keys)
        if (groups[key]?.isNotEmpty ?? false) ...[
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
              child: Text('${titles[key]} · ${groups[key]!.length}', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: key == 'overdue' ? Brand.red : Brand.text)),
            ),
          ),
          SliverList.builder(
            itemCount: groups[key]!.length,
            itemBuilder: (context, i) {
              final (kind, item) = groups[key]![i];
              if (kind == 'deal') {
                return DealRow(
                  deal: item,
                  boot: boot,
                  onTap: () => _open(item),
                  trailing: boot.canWrite
                      ? Column(
                          children: [
                            IconButton(tooltip: 'Done', icon: const Icon(Icons.check_circle_outline, color: Brand.blue), onPressed: () => _done(item)),
                            IconButton(tooltip: 'Snooze', icon: const Icon(Icons.snooze, color: Brand.muted), onPressed: () => _snooze(item)),
                          ],
                        )
                      : null,
                );
              }
              final deal = item['deal'] is Map ? Map<String, dynamic>.from(item['deal'] as Map) : null;
              final kindLabel = taskKinds.firstWhere((k) => k.$1 == item['kind'], orElse: () => ('todo', 'To do')).$2;
              return FlatRow(
                onTap: deal == null ? null : () => _open({...deal, 'id': item['lead_id']}),
                padding: const EdgeInsets.fromLTRB(6, 8, 16, 8),
                child: Row(
                  children: [
                    IconButton(
                      tooltip: 'Mark done',
                      onPressed: boot.canWrite ? () => _tick(item) : null,
                      icon: const Icon(Icons.radio_button_unchecked, color: Brand.blue),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('${item['title']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                          const SizedBox(height: 4),
                          Wrap(
                            spacing: 8,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Pill(kindLabel, icon: Icons.task_alt),
                              FollowPill(item['due_at'] as String?),
                              if (boot.seeAll) OwnerTag(boot.who(item['assigned_to'])),
                              if (deal != null) Text(dealCustomer(deal), style: const TextStyle(fontSize: 12.5, color: Brand.blue, fontWeight: FontWeight.w600)),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
        ],
    ];
  }

  // ── Team: each person's work, and giving deals out ──

  List<Widget> _teamView(PipelineBoot boot, List<Map<String, dynamic>> deals) {
    final team = _team;
    if (team == null) {
      return [const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())))];
    }
    final people = [for (final p in (team['people'] as List? ?? const [])) Map<String, dynamic>.from(p as Map)];
    final none = team['none'] is Map ? Map<String, dynamic>.from(team['none'] as Map) : null;
    final noOwnerIds = [for (final d in deals.where((d) => d['assigned_to'] == null)) '${d['id']}'];
    int n(Map p, String key) => (p[key] as num?)?.toInt() ?? 0;

    Widget person(Map<String, dynamic> p) {
      final id = '${p['id']}';
      final name = id == boot.me ? '${p['name']} (you)' : '${p['name']}';
      final theirs = [for (final d in deals.where((d) => '${d['assigned_to']}' == id)) '${d['id']}'];
      return Panel(
        onTap: () => _go(1, owner: id == boot.me ? 'me' : id),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Avatar('${p['name']}', size: 40),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                      Text('${n(p, 'open')} open deal${n(p, 'open') == 1 ? '' : 's'} · ${dealMoney(p['openValue'], short: true)}', style: const TextStyle(color: Brand.muted)),
                    ],
                  ),
                ),
                if (boot.canAssign && theirs.isNotEmpty)
                  PopupMenuButton<String>(
                    tooltip: 'More',
                    onSelected: (v) {
                      if (v == 'see') _go(1, owner: id == boot.me ? 'me' : id);
                      if (v == 'give') _give(theirs, title: 'Give all of ${p['name']}\'s open deals to', leaveOut: {id});
                    },
                    itemBuilder: (_) => [
                      const PopupMenuItem(value: 'see', child: Text('See their deals')),
                      PopupMenuItem(value: 'give', child: Text('Give their ${theirs.length} open deal${theirs.length == 1 ? '' : 's'} to…')),
                    ],
                  ),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                if (n(p, 'overdue') > 0) Pill('${n(p, 'overdue')} overdue', tone: PillTone.red, icon: Icons.alarm),
                if (n(p, 'dueToday') > 0) Pill('${n(p, 'dueToday')} due today', tone: PillTone.blue, icon: Icons.today),
                if (n(p, 'tasksDue') > 0) Pill('${n(p, 'tasksDue')} task${n(p, 'tasksDue') == 1 ? '' : 's'} due', icon: Icons.task_alt),
                if (n(p, 'wonCount') > 0) Pill('Won ${dealMoney(p['wonValue'], short: true)} this month', tone: PillTone.blue, icon: Icons.emoji_events_outlined),
                Pill('${n(p, 'chats')} chat${n(p, 'chats') == 1 ? '' : 's'}${n(p, 'unreadChats') > 0 ? ' · ${n(p, 'unreadChats')} unread' : ''}', icon: Icons.chat_bubble_outline),
              ],
            ),
          ],
        ),
      );
    }

    return [
      if (none != null && (n(none, 'open') > 0 || n(none, 'chats') > 0))
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: Panel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(children: [Icon(Icons.person_off_outlined, color: Brand.muted), SizedBox(width: 8), Expanded(child: Text('Nobody has these yet', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)))]),
                  const SizedBox(height: 6),
                  Text(
                    '${n(none, 'open')} open deal${n(none, 'open') == 1 ? '' : 's'} · ${dealMoney(none['openValue'], short: true)}${n(none, 'chats') > 0 ? ' · ${n(none, 'chats')} chat${n(none, 'chats') == 1 ? '' : 's'} nobody has' : ''}',
                    style: const TextStyle(color: Brand.muted),
                  ),
                  if (boot.canAssign && noOwnerIds.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(child: OutlinedButton(onPressed: () => _go(1, owner: 'none'), child: const Text('See them'))),
                        const SizedBox(width: 8),
                        Expanded(child: FilledButton.icon(onPressed: () => _give(noOwnerIds, title: 'Give the ${noOwnerIds.length} deals to'), icon: const Icon(Icons.person_add_alt), label: const Text('Give out'))),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      SliverList.separated(
        itemCount: people.length,
        separatorBuilder: (_, _) => const SizedBox(height: 8),
        itemBuilder: (context, i) => Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: person(people[i])),
      ),
      if (!boot.seeAll)
        const SliverToBoxAdapter(
          child: Padding(
            padding: EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: Text('You see your own work. A manager sees the whole team and gives out deals and chats.', style: TextStyle(color: Brand.muted)),
          ),
        ),
    ];
  }
}
