import 'package:flutter/material.dart';

import '../../data/app_state.dart';
import '../../data/format.dart';
import '../../data/tickets_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import '../pipeline/pipeline_parts.dart' show TabsHeader, WordTabs;
import 'chat_screen.dart';

/// Tickets, as on the web (owner, 30 Nov 2026: "improve the tickets flow"): tiles that open a list (Need a reply,
/// Urgent, No one has it / Open, Solved today), Open | Solved, the lists as chips, search and dates, "do first" order
/// (urgent, then the longest waiting), and for each ticket: open the chat, take it, give it to someone, urgent, make
/// a deal, mark it solved with a note of what was done.
class TicketsScreen extends StatefulWidget {
  const TicketsScreen({super.key});
  @override
  State<TicketsScreen> createState() => _TicketsScreenState();
}

class _TicketsScreenState extends State<TicketsScreen> {
  String _status = 'open';
  String _view = 'all';
  String _query = '';
  String _range = 'all'; // all, today, 7, 30, custom
  DateTimeRange? _custom;
  List<Map<String, dynamic>>? _tickets;
  Map<String, dynamic> _counts = const {};
  List<Map<String, dynamic>> _team = const [];
  List<Map<String, dynamic>> _stages = const [];
  Map<String, dynamic> _can = const {};
  String? _me;
  // The Sales Pipeline add-on is on: "Make a deal" shows (an older server sends nothing: shown as before)
  bool _pipeline = true;
  int _more = 0;
  bool _loading = false;
  String _error = '';
  int _ask = 0;

  @override
  void initState() {
    super.initState();
    _load(meta: true);
  }

  String _day(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  (String?, String?) get _dates {
    final today = DateTime.now().toUtc().add(const Duration(hours: 5, minutes: 30));
    final t = DateTime(today.year, today.month, today.day);
    return switch (_range) {
      'today' => (_day(t), _day(t)),
      '7' => (_day(t.subtract(const Duration(days: 6))), _day(t)),
      '30' => (_day(t.subtract(const Duration(days: 29))), _day(t)),
      'custom' when _custom != null => (_day(_custom!.start), _day(_custom!.end)),
      _ => (null, null),
    };
  }

  Future<void> _load({bool meta = false, bool more = false}) async {
    final app = AppScope.read(context);
    final ask = ++_ask;
    setState(() {
      _loading = true;
      _error = '';
    });
    final (from, to) = _dates;
    try {
      final data = await app.backend.get('/api/tickets', {
        'organizationId': app.orgId,
        'view': 'list',
        'status': _status,
        if (_status == 'open') 'show': _view,
        if (_status == 'open') 'sort': 'queue',
        if (_query.isNotEmpty) 'q': _query,
        'from': ?from,
        'to': ?to,
        if (more) 'offset': '${_tickets?.length ?? 0}',
        if (meta) 'meta': '1',
      });
      if (!mounted || ask != _ask) return;
      final list = [for (final t in (data['tickets'] as List? ?? const [])) Map<String, dynamic>.from(t)];
      setState(() {
        _tickets = more ? [...?_tickets, ...list] : list;
        _counts = Map<String, dynamic>.from(data['counts'] as Map? ?? const {});
        _more = (data['more'] as num?)?.toInt() ?? 0;
        if (meta) {
          _team = [for (final u in (data['team'] as List? ?? const [])) Map<String, dynamic>.from(u)];
          _stages = [for (final s in (data['stages'] as List? ?? const [])) Map<String, dynamic>.from(s)];
          _can = Map<String, dynamic>.from(data['can'] as Map? ?? const {});
          _me = data['me']?.toString() ?? app.me?['user']?['id']?.toString();
          _pipeline = data['pipeline'] != false;
        }
      });
    } catch (e) {
      if (mounted && ask == _ask) setState(() => _error = '$e'.replaceFirst('Exception: ', ''));
    } finally {
      if (mounted && ask == _ask) setState(() => _loading = false);
    }
  }

  /// After a change: this list, and the open tickets the chats use.
  Future<void> _refresh() async {
    final app = AppScope.read(context);
    await _load();
    app.load('tickets', '/api/tickets', force: true);
  }

  void _pick(String status, [String view = 'all']) {
    setState(() {
      _status = status;
      _view = view;
    });
    _load();
  }

  bool get _seeAll => _can['seeAll'] != false;

  /// "You", a teammate's name, or null when nobody has it.
  String? _who(Object? id) {
    if (id == null) return null;
    if ('$id' == _me) return 'You';
    return '${_team.cast<Map?>().firstWhere((u) => u!['id'] == id, orElse: () => null)?['name'] ?? 'A teammate'}';
  }

  Future<void> _change(Map t, Map<String, dynamic> body, String done) async {
    final app = AppScope.read(context);
    try {
      await app.ask('/api/tickets', {'ticketId': t['id'], ...body}, method: 'PATCH');
      if (mounted) toast(context, done);
      await _refresh();
    } catch (e) {
      if (mounted) toast(context, '$e'.replaceFirst('Exception: ', ''));
    }
  }

  void _openChat(Map t) {
    final app = AppScope.read(context);
    final found = app.findChat('${t['conversation_id']}');
    final c = (t['contacts'] as Map?) ?? const {};
    final conversation = found != null
        ? Map<String, dynamic>.from(found)
        : {
            'id': t['conversation_id'],
            'contact': {'id': t['contact_id'], ...c},
            if (t['channel'] == 'instagram') 'channel': 'instagram',
          };
    Navigator.push(context, MaterialPageRoute(builder: (_) => ChatScreen(conversation: conversation)));
  }

  Future<void> _assign(Map t) async {
    final picked = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheet) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text('Who has it', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            ),
            ListTile(
              leading: const Icon(Icons.person_off_outlined),
              title: const Text('No one yet'),
              trailing: t['assigned_to'] == null ? const Icon(Icons.check, color: Brand.blue) : null,
              onTap: () => Navigator.pop(sheet, ''),
            ),
            for (final u in _team.where((u) => u['canReply'] != false || u['id'] == t['assigned_to']))
              ListTile(
                leading: Avatar('${u['name']}', size: 34),
                title: Text(u['id'] == _me ? '${u['name']} (you)' : '${u['name']}'),
                trailing: t['assigned_to'] == u['id'] ? const Icon(Icons.check, color: Brand.blue) : null,
                onTap: () => Navigator.pop(sheet, '${u['id']}'),
              ),
          ],
        ),
      ),
    );
    if (picked == null) return;
    await _change(t, {'assignedTo': picked.isEmpty ? null : picked}, picked.isEmpty ? 'Nobody has it now.' : 'Given to ${_who(picked)}.');
  }

  Future<void> _toDeal(Map t) async {
    final moved = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => _ToDealScreen(ticket: Map<String, dynamic>.from(t), stages: _stages, team: _team, canAssign: _can['assign'] == true),
      ),
    );
    if (moved == true) await _refresh();
  }

  /// Mark solved, with a note of what was done (not a must).
  Future<void> _solve(Map t) async {
    final note = TextEditingController();
    final go = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Mark solved'),
        content: TextField(
          controller: note,
          maxLength: 500,
          minLines: 2,
          maxLines: 4,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'What did you do? (not a must)', hintText: 'Like: Sent a new bill, refund given'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialog, false), child: const Text('Back')),
          FilledButton(onPressed: () => Navigator.pop(dialog, true), child: const Text('Mark solved')),
        ],
      ),
    );
    final text = note.text.trim();
    note.dispose();
    if (go != true) return;
    await _change(t, {'status': 'resolved', 'note': text}, 'Ticket solved.');
  }

  Future<void> _actions(Map t) async {
    final open = ticketOpen(t);
    final write = _can['write'] != false;
    final timing = ticketTiming(t, DateTime.now());
    final owner = _who(t['assigned_to']);
    final summary = '${t['summary'] ?? ''}'.trim();
    final note = '${t['resolution_note'] ?? ''}'.trim();
    final urgent = t['priority'] == 'urgent';
    void go(BuildContext sheet, VoidCallback then) {
      Navigator.pop(sheet);
      then();
    }

    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      // Taller than the usual sheet allows on small phones (managers see several buttons): it scrolls instead
      isScrollControlled: true,
      builder: (sheet) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('${t['subject'] ?? t['title'] ?? 'Ticket'}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 4),
              Text(
                '${ticketCustomer(t)} · ${timing.text}',
                style: TextStyle(color: timing.late ? Brand.red : Brand.muted, fontWeight: timing.late ? FontWeight.w600 : null),
              ),
              if (summary.isNotEmpty && summary != '${t['subject']}') ...[
                const SizedBox(height: 6),
                Text('AI summary: $summary', style: const TextStyle(color: Brand.textSoft)),
              ],
              if (!open && note.isNotEmpty) ...[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(color: Brand.blueSoft, borderRadius: BorderRadius.circular(10)),
                  child: Text('How it was solved: $note', style: const TextStyle(color: Brand.text)),
                ),
              ],
              const SizedBox(height: 6),
              Text('Who has it: ${owner ?? 'No one yet'}', style: const TextStyle(color: Brand.muted)),
              const SizedBox(height: 14),
              FilledButton.icon(
                onPressed: () => go(sheet, () => _openChat(t)),
                icon: const Icon(Icons.chat_outlined),
                label: const Text('Open the chat'),
              ),
              if (write && open && _can['assign'] != true && canTakeTicket(t)) ...[
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: () => go(sheet, () => _change(t, {'assignedTo': _me}, 'The ticket is yours.')),
                  icon: const Icon(Icons.how_to_reg_outlined),
                  label: const Text('Take it'),
                ),
              ],
              if (_can['assign'] == true && open) ...[
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: () => go(sheet, () => _assign(t)),
                  icon: const Icon(Icons.person_add_alt),
                  label: const Text('Give it to someone'),
                ),
              ],
              if (write && open) ...[
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: () => go(sheet, () => _change(t, {'priority': urgent ? 'normal' : 'urgent'}, urgent ? 'Not urgent now.' : 'Marked urgent.')),
                  icon: Icon(Icons.local_fire_department_outlined, color: urgent ? Brand.red : null),
                  label: Text(urgent ? 'Not urgent' : 'Mark urgent'),
                ),
                if (_pipeline) ...[
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    onPressed: () => go(sheet, () => _toDeal(t)),
                    icon: const Icon(Icons.trending_up),
                    label: const Text('Make a deal'),
                  ),
                ],
              ],
              if (write) ...[
                const SizedBox(height: 8),
                open
                    ? FilledButton.icon(
                        onPressed: () => go(sheet, () => _solve(t)),
                        icon: const Icon(Icons.check_circle_outline),
                        label: const Text('Mark solved'),
                      )
                    : OutlinedButton.icon(
                        onPressed: () => go(sheet, () => _change(t, {'status': 'open'}, 'Ticket opened again.')),
                        icon: const Icon(Icons.replay),
                        label: const Text('Open it again'),
                      ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tickets = _tickets;
    final now = DateTime.now();
    int n(String key) => (_counts[key] as num?)?.toInt() ?? 0;
    final openList = _status == 'open';
    final waiting = n('waiting');
    final urgent = n('urgent');
    final filtered = _query.isNotEmpty || _range != 'all' || (openList && _view != 'all');
    // The lists in one row of soft word tabs, with how many are in each where we know it
    String withCount(String label, String key) => n(key) > 0 ? '$label ${n(key)}' : label;
    final views = [
      for (final (id, label) in ticketViews)
        if (id != 'unassigned' || _seeAll)
          (
            id,
            switch (id) {
              'all' => 'All',
              'waiting' => withCount(label, 'waiting'),
              'urgent' => withCount(label, 'urgent'),
              'mine' => withCount(label, 'mine'),
              'unassigned' => withCount(label, 'unassigned'),
              _ => label,
            },
          ),
    ];
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: const Text('Tickets'),
        actions: [
          IconButton(
            tooltip: 'Dates',
            onPressed: _pickRange,
            icon: Badge(isLabelVisible: _range != 'all', smallSize: 8, backgroundColor: Brand.blue, child: const Icon(Icons.calendar_month_outlined)),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => _load(meta: true),
        child: CustomScrollView(
          slivers: [
            // One line of what matters: how many are open, and who is waiting
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 2, 16, 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text.rich(
                      TextSpan(children: [
                        TextSpan(text: '${n('open')}', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700, color: Brand.text)),
                        TextSpan(text: n('open') == 1 ? '  open ticket' : '  open tickets', style: const TextStyle(fontSize: 15, color: Brand.muted)),
                      ]),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      waiting == 0 && urgent == 0
                          ? 'Nobody is waiting for a reply · ${n('solvedToday')} solved today'
                          : [if (waiting > 0) '$waiting waiting for a reply', if (urgent > 0) '$urgent urgent'].join(' · '),
                      style: TextStyle(fontSize: 14, color: waiting > 0 || urgent > 0 ? Brand.red : Brand.muted, fontWeight: waiting > 0 || urgent > 0 ? FontWeight.w600 : null),
                    ),
                  ],
                ),
              ),
            ),
            SliverPersistentHeader(
              pinned: true,
              delegate: TabsHeader(
                labels: ['Open', 'Solved'],
                picked: openList ? 0 : 1,
                onPick: (i) => i == 0 ? _pick('open', _view) : _pick('resolved'),
                badges: {0: waiting},
              ),
            ),
            if (openList) SliverToBoxAdapter(child: WordTabs<String>(items: views, picked: _view, onPick: (id) => _pick('open', id))),
            SliverToBoxAdapter(
              child: Padding(
                padding: EdgeInsets.only(top: openList ? 0 : 8),
                child: SearchField(
                  hint: 'Find a customer, number or words',
                  onChanged: (v) {
                    _query = v.trim();
                    _load();
                  },
                ),
              ),
            ),
            if (_range != 'all')
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: InputChip(
                      avatar: const Icon(Icons.calendar_month_outlined, size: 16),
                      label: Text(_rangeLabel),
                      onPressed: _pickRange,
                      onDeleted: () {
                        setState(() => _range = 'all');
                        _load();
                      },
                    ),
                  ),
                ),
              ),
            if (_error.isNotEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: Text(_error, style: const TextStyle(color: Brand.red)),
                ),
              ),
            if (tickets == null)
              const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())))
            else if (tickets.isEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: EmptyState(
                    icon: Icons.check_circle_outline,
                    title: filtered ? 'Nothing here' : (openList ? 'All caught up' : 'No solved tickets yet'),
                    text: filtered
                        ? 'Try another list, search or dates.'
                        : openList
                        ? 'No customer is waiting for your team. A ticket comes here when the AI hands a chat over, or someone raises one.'
                        : 'Tickets your team marks solved are kept here, with what they did.',
                  ),
                ),
              )
            else
              SliverList.separated(
                itemCount: tickets.length,
                separatorBuilder: (_, _) => const Divider(indent: 72, height: 1),
                itemBuilder: (_, i) => _row(tickets[i], now),
              ),
            if (_more > 0)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: OutlinedButton(onPressed: _loading ? null : () => _load(more: true), child: Text('Show more ($_more)')),
                ),
              ),
            const SliverToBoxAdapter(child: SizedBox(height: 24)),
          ],
        ),
      ),
    );
  }

  String get _rangeLabel => switch (_range) {
    'today' => 'Today',
    '7' => 'Last 7 days',
    '30' => 'Last 30 days',
    'custom' when _custom != null => '${formatDay(_custom!.start)} – ${formatDay(_custom!.end)}',
    _ => 'Any day',
  };

  /// Dates in one small sheet (they were a third row of chips).
  Future<void> _pickRange() async {
    final picked = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Align(alignment: Alignment.centerLeft, child: Text('Which days', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
            ),
            for (final (id, label) in [('all', 'Any day'), ('today', 'Today'), ('7', 'Last 7 days'), ('30', 'Last 30 days'), ('custom', 'Pick dates…')])
              ListTile(
                title: Text(label),
                trailing: _range == id ? const Icon(Icons.check, color: Brand.blue) : null,
                onTap: () => Navigator.pop(sheet, id),
              ),
          ],
        ),
      ),
    );
    if (picked == null || !mounted) return;
    if (picked == 'custom') {
      final now = DateTime.now();
      final range = await showDateRangePicker(context: context, firstDate: DateTime(now.year - 3), lastDate: now, initialDateRange: _custom);
      if (range == null) return;
      _custom = range;
    }
    setState(() => _range = picked);
    _load();
  }

  Widget _row(Map<String, dynamic> t, DateTime now) {
    final open = ticketOpen(t);
    final timing = ticketTiming(t, now);
    final summary = '${t['summary'] ?? ''}'.trim();
    final note = '${t['resolution_note'] ?? ''}'.trim();
    final reason = ticketReasonLabels['${t['reason'] ?? ''}'];
    final owner = _who(t['assigned_to']);
    final solvedBy = _who(t['resolved_by']);
    return FlatRow(
      onTap: () => _actions(t),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Avatar(ticketCustomer(t), size: 44),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      flex: 3,
                      child: Text(ticketCustomer(t), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)),
                    ),
                    const SizedBox(width: 8),
                    // Large text: the time line shortens instead of pushing past the edge
                    Flexible(
                      flex: 2,
                      child: Text(
                        timing.text,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.right,
                        style: TextStyle(
                          fontSize: 12,
                          color: !open ? Brand.blue : (timing.late ? Brand.red : Brand.muted),
                          fontWeight: !open || timing.late ? FontWeight.w600 : null,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 2),
                Text('${t['subject'] ?? t['title'] ?? 'Ticket'}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14.5, color: Brand.text)),
                if (summary.isNotEmpty && summary != '${t['subject']}')
                  Text('AI summary: $summary', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Brand.textSoft)),
                if (!open && note.isNotEmpty)
                  Text('✓ $note', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Brand.blue)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    if (open && t['priority'] == 'urgent') const Pill('Urgent', tone: PillTone.red, icon: Icons.local_fire_department_outlined),
                    if (reason != null) Pill(reason),
                    if (ticketOnInstagram(t)) const Pill('Instagram', icon: Icons.camera_alt_outlined),
                    if (open && t['ai_paused'] == true) const Pill('AI paused', icon: Icons.smart_toy_outlined),
                    if (open)
                      Pill(owner == null ? 'No one has it' : (owner == 'You' ? 'You have it' : owner), icon: Icons.person_outline)
                    else if ((solvedBy ?? owner) != null)
                      Pill('By ${(solvedBy ?? owner) == 'You' ? 'you' : solvedBy ?? owner}', icon: Icons.person_outline),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Make a Sales Pipeline deal from a ticket (like the web's Make a deal).
class _ToDealScreen extends StatefulWidget {
  const _ToDealScreen({required this.ticket, required this.stages, required this.team, required this.canAssign});
  final Map<String, dynamic> ticket;
  final List<Map<String, dynamic>> stages, team;
  final bool canAssign;
  @override
  State<_ToDealScreen> createState() => _ToDealScreenState();
}

class _ToDealScreenState extends State<_ToDealScreen> {
  late final _title = TextEditingController(text: '${ticketCustomer(widget.ticket)}: ${widget.ticket['subject'] ?? widget.ticket['title'] ?? ''}');
  final _value = TextEditingController();
  String _priority = 'medium';
  late String? _stage = widget.stages.isEmpty ? null : '${widget.stages.first['id']}';
  String? _owner;
  bool _resolve = true;
  bool _busy = false;
  String _error = '';

  @override
  void initState() {
    super.initState();
    _owner = AppScope.read(context).me?['user']?['id']?.toString();
  }

  Future<void> _save() async {
    final app = AppScope.read(context);
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await app.ask('/api/tickets/to-deal', {
        'ticketId': widget.ticket['id'],
        'title': _title.text.trim(),
        'value': _value.text.trim().isEmpty ? null : _value.text.trim(),
        'priority': _priority,
        'pipeline_stage_id': _stage,
        if (widget.canAssign) 'assigned_to': _owner,
        'resolve': _resolve,
      });
      if (!mounted) return;
      toast(context, _resolve ? 'Deal made and the ticket solved.' : 'Deal made. It is in the Sales Pipeline.');
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) setState(() => _error = '$e'.replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Make a deal')),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        TextField(
          controller: _title,
          decoration: const InputDecoration(labelText: 'Deal name', hintText: 'e.g. Bridal package for Kavya'),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _value,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: 'Value (${currencySymbol()}, if you know it)', hintText: 'e.g. 5000'),
        ),
        const SizedBox(height: 16),
        const Text('How hot is it?', style: TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        Wrap(
          spacing: 6,
          children: [
            for (final (id, label) in [('high', 'Hot'), ('medium', 'Warm'), ('low', 'Cold')])
              ChoiceChip(label: Text(label), selected: _priority == id, onSelected: (_) => setState(() => _priority = id)),
          ],
        ),
        const SizedBox(height: 16),
        const Text('Stage', style: TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        if (widget.stages.isEmpty)
          const Text('The first stage of your pipeline.', style: TextStyle(color: Brand.muted))
        else
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [for (final s in widget.stages) ChoiceChip(label: Text('${s['name']}'), selected: _stage == s['id'], onSelected: (_) => setState(() => _stage = '${s['id']}'))],
          ),
        if (widget.canAssign && widget.team.isNotEmpty) ...[
          const SizedBox(height: 16),
          const Text('Who owns the deal', style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [for (final u in widget.team) ChoiceChip(label: Text('${u['name']}'), selected: _owner == u['id'], onSelected: (_) => setState(() => _owner = '${u['id']}'))],
          ),
        ],
        const SizedBox(height: 8),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          value: _resolve,
          activeThumbColor: Colors.white,
          activeTrackColor: Brand.blue,
          onChanged: (v) => setState(() => _resolve = v),
          title: const Text('Mark the ticket solved', style: TextStyle(fontWeight: FontWeight.w700)),
          subtitle: const Text('The deal carries on in the Sales Pipeline'),
        ),
        if (_error.isNotEmpty) Text(_error, style: const TextStyle(color: Brand.red)),
        const SizedBox(height: 12),
        FilledButton.icon(
          onPressed: _busy ? null : _save,
          icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.trending_up),
          label: const Text('Make the deal'),
        ),
      ],
    ),
  );
}
