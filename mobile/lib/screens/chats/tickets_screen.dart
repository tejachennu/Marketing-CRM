import 'dart:async';

import 'package:flutter/material.dart';

import '../../data/app_state.dart';
import '../../data/backend.dart' show ApiException;
import '../../data/format.dart';
import '../../data/tickets_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import 'ticket_screen.dart';

/// Tickets, as on the web (owner, 30 Nov 2026: "improve the tickets flow"): tiles that open a list (Need a reply,
/// Urgent, No one has it / Open, Solved today), Open | Solved, the lists as chips, search and dates, "do first" order
/// (urgent, then the longest waiting). A ticket opens its own page (ticket_screen.dart): the customer from the business
/// app in use, the chat with a reply box, take it / give it, urgent, make a deal, mark it solved and on to the next one.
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

  /// The search waits until typing pauses (not one request per letter).
  Timer? _typing;

  @override
  void initState() {
    super.initState();
    _load(meta: true);
  }

  @override
  void dispose() {
    _typing?.cancel();
    super.dispose();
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
        _more = numOrNull(data['more'])?.toInt() ?? 0;
        if (meta) {
          _team = [for (final u in (data['team'] as List? ?? const [])) Map<String, dynamic>.from(u)];
          _stages = [for (final s in (data['stages'] as List? ?? const [])) Map<String, dynamic>.from(s)];
          _can = Map<String, dynamic>.from(data['can'] as Map? ?? const {});
          _me = data['me']?.toString() ?? app.me?['user']?['id']?.toString();
          _pipeline = data['pipeline'] != false;
        }
      });
    } catch (e) {
      // Plan ended: the profile reload brings up the plan screen
      if (e is ApiException && e.status == 402) unawaited(app.load('me', '/api/mobile/me', force: true));
      if (mounted && ask == _ask) {
        setState(() {
          _error = '$e'.replaceFirst('Exception: ', '');
          // No internet: the open tickets the phone has (never a spinner that does not stop)
          _tickets ??= _status == 'open'
              ? [for (final t in (app.cached('tickets')?['tickets'] as List? ?? const [])) if (t is Map && ticketOpen(t)) Map<String, dynamic>.from(t)]
              : const [];
        });
      }
    } finally {
      if (mounted && ask == _ask) setState(() => _loading = false);
    }
  }

  /// A new filter, search or dates: the old rows go at once (a spinner until the new ones come), so a tap never
  /// opens a ticket from the list that was on screen before.
  void _filtered(VoidCallback change) {
    setState(() {
      change();
      _tickets = null;
      _more = 0;
    });
    _load();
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

  TicketMeta get _meta => TicketMeta(team: _team, stages: _stages, can: _can, me: _me, pipeline: _pipeline);

  /// The ticket's page; "Next ticket" there opens the next open one in this list.
  Future<void> _openTicket(Map<String, dynamic> t) async {
    final list = [...?_tickets];
    final result = await Navigator.push<Object?>(context, MaterialPageRoute(builder: (_) => TicketScreen(ticket: t, meta: _meta, canNext: true)));
    if (!mounted) return;
    await _refresh();
    if (result != 'next' || !mounted) return;
    // The next one from the list as it was (the solved one has left the fresh list), else the fresh list's first
    final next = nextTicket(list, t['id']) ?? nextTicket([...?_tickets], t['id']);
    if (next == null) return toast(context, 'All caught up. No other open tickets.');
    final fresh = _tickets?.cast<Map<String, dynamic>?>().firstWhere((x) => x!['id'] == next['id'], orElse: () => null);
    await _openTicket(fresh ?? next);
  }

  /// How many filters are on (a list other than "All open", dates other than "Any day").
  int get _filterCount => (_status == 'open' && _view != 'all' ? 1 : 0) + (_range != 'all' ? 1 : 0);

  /// "Urgent · Last 7 days"
  String get _filterWords => [
    if (_status == 'open' && _view != 'all') ticketViews.firstWhere((v) => v.$1 == _view, orElse: () => ticketViews.first).$2,
    if (_range != 'all') _rangeWords,
  ].join(' · ');

  String get _rangeWords => switch (_range) {
    'today' => 'Today',
    '7' => 'Last 7 days',
    '30' => 'Last 30 days',
    'custom' when _custom != null => '${formatDay(_custom!.start)} – ${formatDay(_custom!.end)}',
    _ => 'Any day',
  };

  /// One sheet with the lists (open tickets) and the dates; the list reloads when it closes.
  Future<void> _filters() async {
    final before = (_view, _range, _custom);
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (sheet) => StatefulBuilder(
        builder: (sheet, setSheet) {
          void set(VoidCallback change) {
            setState(change);
            setSheet(() {});
          }

          Widget heading(String text) => Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 6),
            child: Text(text, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: Brand.blue)),
          );
          return SafeArea(
            child: ConstrainedBox(
              constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(sheet).height * 0.85),
              child: ListView(
                shrinkWrap: true,
                children: [
                  if (_status == 'open') ...[
                    heading('Show'),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final (id, label) in ticketViews)
                            if (id != 'unassigned' || _seeAll) ChoiceChip(label: Text(label), selected: _view == id, onSelected: (_) => set(() => _view = id)),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                  heading('When'),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final (id, label) in [('all', 'Any day'), ('today', 'Today'), ('7', 'Last 7 days'), ('30', 'Last 30 days')])
                          ChoiceChip(label: Text(label), selected: _range == id, onSelected: (_) => set(() => _range = id)),
                        ChoiceChip(
                          avatar: const Icon(Icons.date_range, size: 16),
                          label: Text(_range == 'custom' && _custom != null ? _rangeWords : 'Pick dates'),
                          selected: _range == 'custom',
                          onSelected: (_) async {
                            final now = DateTime.now();
                            final picked = await showDateRangePicker(context: sheet, firstDate: DateTime(now.year - 3), lastDate: now, initialDateRange: _custom);
                            if (picked == null) return;
                            set(() {
                              _custom = picked;
                              _range = 'custom';
                            });
                          },
                        ),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                    // Two halves: fits a 320px phone with large text
                    child: Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            onPressed: () => set(() {
                              _view = 'all';
                              _range = 'all';
                            }),
                            child: const Text('Clear'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: FilledButton(onPressed: () => Navigator.pop(sheet), child: const Text('Show tickets', maxLines: 1, overflow: TextOverflow.ellipsis)),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
    if (mounted && (_view, _range, _custom) != before) _load();
  }

  @override
  Widget build(BuildContext context) {
    final tickets = _tickets;
    final now = DateTime.now();
    int n(String key) => (_counts[key] as num?)?.toInt() ?? 0;
    Widget tile(String label, int value, IconData icon, String hint, {bool alert = false, bool picked = false, required VoidCallback onTap}) => Expanded(
      child: Material(
        color: Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: picked ? Brand.blue : (alert ? const Color(0xFFF3C7C7) : Brand.line), width: picked ? 1.5 : 1),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(icon, size: 15, color: Brand.muted),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, color: Brand.muted, fontWeight: FontWeight.w600)),
                    ),
                  ],
                ),
                const SizedBox(height: 2),
                Text('$value', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: alert ? Brand.red : Brand.text)),
                Text(hint, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: Brand.faint)),
              ],
            ),
          ),
        ),
      ),
    );
    final openList = _status == 'open';
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: const Text('Tickets')),
      body: RefreshIndicator(
        onRefresh: () => _load(meta: true),
        child: ListView(
          padding: const EdgeInsets.only(bottom: 24),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
              child: Column(
                children: [
                  Row(
                    children: [
                      tile('Need a reply', n('waiting'), Icons.mark_chat_unread_outlined, n('waiting') > 0 ? 'customers waiting' : 'nobody is waiting',
                          alert: n('waiting') > 0, picked: openList && _view == 'waiting', onTap: () => _pick('open', 'waiting')),
                      const SizedBox(width: 8),
                      tile('Urgent', n('urgent'), Icons.local_fire_department_outlined, n('urgent') > 0 ? 'do these first' : 'none right now',
                          alert: n('urgent') > 0, picked: openList && _view == 'urgent', onTap: () => _pick('open', 'urgent')),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      _seeAll
                          ? tile('No one has it', n('unassigned'), Icons.person_add_alt, n('unassigned') > 0 ? 'give them out' : '${n('open')} open in all',
                              picked: openList && _view == 'unassigned', onTap: () => _pick('open', 'unassigned'))
                          : tile('Open', n('open'), Icons.inbox_outlined, 'given to you', picked: openList && _view == 'all', onTap: () => _pick('open')),
                      const SizedBox(width: 8),
                      tile('Solved today', n('solvedToday'), Icons.check_circle_outline, '${n('resolved')} solved in all', picked: !openList, onTap: () => _pick('resolved')),
                    ],
                  ),
                ],
              ),
            ),
            SearchField(
              hint: 'Find a customer, number or words',
              onChanged: (v) {
                _typing?.cancel();
                _typing = Timer(const Duration(milliseconds: 400), () {
                  if (!mounted || v.trim() == _query) return;
                  _filtered(() => _query = v.trim());
                });
              },
            ),
            // Open | Solved, and one Filter button for the lists and dates (the tiles above are the quick ways in)
            Padding(
              padding: const EdgeInsets.fromLTRB(0, 0, 8, 0),
              child: Row(
                children: [
                  Expanded(
                    child: FilterChips(
                      children: [
                        ChoiceChip(
                          label: Text('Open ${_counts['open'] ?? ''}'.trim()),
                          selected: openList,
                          onSelected: (_) => _pick('open', _view),
                        ),
                        ChoiceChip(
                          label: Text('Solved ${_counts['resolved'] ?? ''}'.trim()),
                          selected: !openList,
                          onSelected: (_) => _pick('resolved'),
                        ),
                      ],
                    ),
                  ),
                  TextButton.icon(
                    onPressed: _filters,
                    icon: const Icon(Icons.tune, size: 20),
                    label: Text(_filterCount == 0 ? 'Filter' : 'Filter · $_filterCount'),
                  ),
                ],
              ),
            ),
            if (_filterCount > 0)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: InputChip(
                    label: Text(_filterWords, maxLines: 1, overflow: TextOverflow.ellipsis),
                    onPressed: _filters,
                    onDeleted: () {
                      setState(() {
                        _view = 'all';
                        _range = 'all';
                      });
                      _load();
                    },
                    deleteButtonTooltipMessage: 'Clear',
                  ),
                ),
              ),
            if (_error.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                child: Text(_error, style: const TextStyle(color: Brand.red)),
              ),
            if (tickets == null)
              // (no spinner forever when the list could not be fetched: the reason shows above, pull down to try again)
              _loading || _error.isEmpty
                  ? const Padding(
                      padding: EdgeInsets.all(40),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  : const SizedBox.shrink()
            else if (tickets.isEmpty)
              Padding(
                padding: const EdgeInsets.all(16),
                child: EmptyState(
                  icon: Icons.check_circle_outline,
                  title: _query.isNotEmpty || _range != 'all' || (openList && _view != 'all')
                      ? 'Nothing here'
                      : openList
                      ? 'All caught up'
                      : 'No solved tickets yet',
                  text: _query.isNotEmpty || _range != 'all' || (openList && _view != 'all')
                      ? 'Try another list, search or dates.'
                      : openList
                      ? 'No customer is waiting for your team. A ticket comes here when the AI hands a chat over, or someone raises one.'
                      : 'Tickets your team marks solved are kept here, with what they did.',
                ),
              )
            else
              for (var i = 0; i < tickets.length; i++) ...[
                if (i > 0) const Divider(indent: 72, height: 1),
                _row(tickets[i], now),
              ],
            if (_more > 0)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                child: OutlinedButton(onPressed: _loading ? null : () => _load(more: true), child: Text('Show more ($_more)')),
              ),
          ],
        ),
      ),
    );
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
      onTap: () => _openTicket(t),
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
