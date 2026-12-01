import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../config.dart';
import '../../data/app_state.dart';
import '../../data/format.dart';
import '../../data/tickets_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import '../pipeline/deal_screen.dart';
import 'chat_parts.dart' show messageText;
import 'chat_screen.dart';

/// What a ticket screen needs from the tickets list: the team, deal stages, what this person may do, and whether the
/// Sales Pipeline is on. Opened from a chat (no list), the page asks the server for it.
class TicketMeta {
  const TicketMeta({this.team = const [], this.stages = const [], this.can = const {}, this.me, this.pipeline = true});
  final List<Map<String, dynamic>> team, stages;
  final Map<String, dynamic> can;
  final String? me;
  final bool pipeline;

  static TicketMeta read(Map data, String? me) => TicketMeta(
    team: [for (final u in (data['team'] as List? ?? const [])) Map<String, dynamic>.from(u)],
    stages: [for (final s in (data['stages'] as List? ?? const [])) Map<String, dynamic>.from(s)],
    can: Map<String, dynamic>.from(data['can'] as Map? ?? const {}),
    me: data['me']?.toString() ?? me,
    pipeline: data['pipeline'] != false,
  );

  bool get write => can['write'] != false;
  bool get assign => can['assign'] == true;

  /// "You", a teammate's name, or null when nobody has it.
  String? who(Object? id) {
    if (id == null) return null;
    if ('$id' == me) return 'You';
    return '${team.cast<Map?>().firstWhere((u) => u!['id'] == id, orElse: () => null)?['name'] ?? 'A teammate'}';
  }
}

/// One ticket, the same for every business (owner, 1 Dec 2026: "tickets for all 3 common, build it in the mobile
/// app"): what the customer needs, who has it, the customer from the business app in use (next booking and last bill
/// for Front Desk, latest order for E-commerce, open deal for the Sales Pipeline), the chat with a reply box while the
/// customer's window is open, then Mark solved with a note and on to the next ticket.
///
/// Pops with `'next'` when the person asks for the next ticket.
class TicketScreen extends StatefulWidget {
  const TicketScreen({super.key, required this.ticket, this.meta, this.canNext = false});
  final Map<String, dynamic> ticket;
  final TicketMeta? meta;

  /// Opened from the tickets list: after solving it offers the next one.
  final bool canNext;

  @override
  State<TicketScreen> createState() => _TicketScreenState();
}

class _TicketScreenState extends State<TicketScreen> {
  late Map<String, dynamic> _t = Map<String, dynamic>.from(widget.ticket);
  // Opened from a chat (no list): what this person may do comes from their profile until the team list arrives, so a
  // viewer never sees buttons the server would refuse
  late TicketMeta _meta = widget.meta ?? _fromProfile(AppScope.read(context));
  bool _loadFailed = false;

  static TicketMeta _fromProfile(AppState app) => TicketMeta(
    can: {'write': app.can('write'), 'assign': app.can('assign'), 'seeAll': app.can('seeAllChats')},
    me: app.me?['user']?['id']?.toString(),
    pipeline: app.pipelineOn,
  );
  Map<String, dynamic>? _customer;
  List<Map<String, dynamic>>? _messages;
  final _reply = TextEditingController();
  bool _sending = false;
  bool _busy = false;
  String _error = '';

  @override
  void initState() {
    super.initState();
    _load(meta: widget.meta == null);
  }

  @override
  void dispose() {
    _reply.dispose();
    super.dispose();
  }

  Future<void> _load({bool meta = false}) async {
    final app = AppScope.read(context);
    final conversation = '${_t['conversation_id'] ?? ''}';
    await Future.wait([
      app.backend
          .get('/api/tickets', {'organizationId': app.orgId, 'view': 'one', 'id': '${_t['id']}'})
          .then((data) {
            if (!mounted) return;
            setState(() {
              if (data['ticket'] is Map) _t = Map<String, dynamic>.from(data['ticket'] as Map);
              _customer = data['customer'] is Map ? Map<String, dynamic>.from(data['customer'] as Map) : const {};
              _error = '';
              _loadFailed = false;
            });
          })
          .catchError((Object e) {
            if (!mounted) return;
            setState(() {
              _error = '$e'.replaceFirst('Exception: ', '');
              _loadFailed = true;
              _customer ??= const {};
            });
          }),
      if (conversation.isNotEmpty)
        app.backend
            .get('/api/messages', {'conversationId': conversation, 'limit': '30'})
            .then((data) {
              if (!mounted) return;
              setState(() => _messages = [for (final m in (data['messages'] as List? ?? const [])) Map<String, dynamic>.from(m)]);
            })
            .catchError((Object _) {
              // The chat could not be fetched (no internet): the phone's own copy, else nothing (never "No messages yet")
              if (!mounted) return;
              final saved = app.cached('messages:$conversation');
              setState(() {
                _loadFailed = true;
                _messages ??= saved == null ? null : [for (final m in (saved['messages'] as List? ?? const [])) Map<String, dynamic>.from(m)];
              });
            }),
      // Opened from a chat: the team and what this person may do
      if (meta)
        app.backend
            .get('/api/tickets', {'organizationId': app.orgId, 'view': 'list', 'status': 'open', 'limit': '1', 'meta': '1'})
            .then((data) {
              if (mounted) setState(() => _meta = TicketMeta.read(data, app.me?['user']?['id']?.toString()));
            })
            .catchError((Object _) {}),
    ]);
  }

  bool get _open => ticketOpen(_t);
  bool get _ig => ticketOnInstagram(_t);
  String get _name => ticketCustomer(_t);
  String? get _phone {
    final raw = '${(_t['contacts'] as Map?)?['phone_number'] ?? ''}';
    if (raw.startsWith('ig:')) return null;
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    return digits.length < 8 ? null : digits;
  }

  int _replyHours(AppState app) => _ig ? (((app.me?['instagram'] as Map?)?['replyHours'] as num?)?.toInt() ?? 24) : 24;

  Future<void> _change(Map<String, dynamic> body, String done) async {
    final app = AppScope.read(context);
    setState(() => _busy = true);
    try {
      final data = await app.ask('/api/tickets', {'ticketId': _t['id'], ...body}, method: 'PATCH');
      if (!mounted) return;
      if (data['ticket'] is Map) setState(() => _t = {..._t, ...Map<String, dynamic>.from(data['ticket'] as Map)});
      // "The AI answers again" only when the server switched it back on (a setting can keep it off)
      toast(context, body['status'] == 'resolved' && data['aiBackOn'] != true ? 'Ticket solved.' : done);
      app.load('tickets', '/api/tickets', force: true);
      _load();
    } catch (e) {
      if (mounted) toast(context, '$e'.replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _openChat() {
    final app = AppScope.read(context);
    final found = app.findChat('${_t['conversation_id']}');
    final c = (_t['contacts'] as Map?) ?? const {};
    final conversation = found != null
        ? Map<String, dynamic>.from(found)
        : {
            'id': _t['conversation_id'],
            'contact': {'id': _t['contact_id'], ...c},
            if (_ig) 'channel': 'instagram',
          };
    Navigator.push(context, MaterialPageRoute(builder: (_) => ChatScreen(conversation: conversation))).then((_) {
      if (mounted) _load();
    });
  }

  Future<void> _call() async {
    final digits = _phone;
    if (digits == null) return toast(context, 'This customer has no phone number saved.');
    final ok = await launchUrl(Uri.parse('tel:+$digits')).catchError((_) => false);
    if (!ok && mounted) toast(context, 'Could not start a call. The number is +$digits.');
  }

  /// Through the phone's outbox, like the chat: offline it waits, and a send whose answer was lost is never sent twice
  /// (the outbox looks for it in the chat first).
  Future<void> _send() async {
    final words = _reply.text.trim();
    if (words.isEmpty || _sending) return;
    final app = AppScope.read(context);
    setState(() => _sending = true);
    try {
      await app.enqueue(
        kind: 'message',
        label: 'Message to $_name: ${words.split('\n').first}',
        path: '/api/messages/send',
        body: {
          'conversationId': _t['conversation_id'],
          'organizationId': app.orgId,
          'phoneNumber': (_t['contacts'] as Map?)?['phone_number'],
          'message': words,
          'channel': _ig ? 'instagram' : 'whatsapp',
        },
      );
      _reply.clear();
      if (!mounted) return;
      toast(context, app.online ? 'Sending to $_name…' : 'Saved on the phone. It goes when the internet is back.');
      await app.flush();
      if (mounted) _load();
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _give() async {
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
              trailing: _t['assigned_to'] == null ? const Icon(Icons.check, color: Brand.blue) : null,
              onTap: () => Navigator.pop(sheet, ''),
            ),
            for (final u in _meta.team.where((u) => u['canReply'] != false || u['id'] == _t['assigned_to']))
              ListTile(
                leading: Avatar('${u['name']}', size: 34),
                title: Text(u['id'] == _meta.me ? '${u['name']} (you)' : '${u['name']}'),
                trailing: _t['assigned_to'] == u['id'] ? const Icon(Icons.check, color: Brand.blue) : null,
                onTap: () => Navigator.pop(sheet, '${u['id']}'),
              ),
          ],
        ),
      ),
    );
    if (picked == null) return;
    await _change({'assignedTo': picked.isEmpty ? null : picked}, picked.isEmpty ? 'Nobody has it now.' : 'Given to ${_meta.who(picked)}.');
  }

  /// Mark solved, with a note of what was done (not a must).
  Future<void> _solve() async {
    final note = await showDialog<String>(context: context, builder: (_) => const _SolveDialog());
    if (note == null) return;
    await _change({'status': 'resolved', 'note': note}, 'Ticket solved. The AI answers this customer again.');
  }

  Future<void> _toDeal() async {
    final moved = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => TicketToDealScreen(ticket: _t, stages: _meta.stages, team: _meta.team, canAssign: _meta.assign),
      ),
    );
    if (moved == true) {
      if (!mounted) return;
      AppScope.read(context).load('tickets', '/api/tickets', force: true);
      _load();
    }
  }

  Future<void> _openFact(TicketFact f) async {
    final app = AppScope.read(context);
    if (f.kind == 'deal' && f.id != null && app.pipelineOn) {
      await Navigator.push(context, MaterialPageRoute(builder: (_) => DealScreen(dealId: f.id!)));
      if (mounted) _load();
      return;
    }
    if (f.kind == 'bill') {
      final token = '${(_customer?['bill'] as Map?)?['token'] ?? ''}';
      if (token.isEmpty) return toast(context, 'Open Bills to see this bill.');
      final ok = await launchUrl(Uri.parse('${AppConfig.apiBase}/i/$token'), mode: LaunchMode.externalApplication).catchError((_) => false);
      if (!ok && mounted) toast(context, 'Could not open the bill.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final now = DateTime.now();
    final timing = ticketTiming(_t, now);
    final summary = '${_t['summary'] ?? ''}'.trim();
    final subject = '${_t['subject'] ?? _t['title'] ?? 'Ticket'}';
    final reason = ticketReasonLabels['${_t['reason'] ?? ''}'];
    final urgent = _t['priority'] == 'urgent';
    final owner = _meta.who(_t['assigned_to']);
    final solvedBy = _meta.who(_t['resolved_by']);
    final note = '${_t['resolution_note'] ?? ''}'.trim();
    final write = _meta.write;
    final messages = _messages;
    final windowOpen = messages != null && ticketWindowOpen(messages, now, hours: _replyHours(app));
    final facts = ticketFacts(_customer, now);
    final first = _name.split(' ').first;

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        titleSpacing: 0,
        title: Row(
          children: [
            Avatar(_name, size: 36),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                  ),
                  Text(
                    timing.text,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 12.5, color: timing.late ? Brand.red : Brand.muted, fontWeight: timing.late ? FontWeight.w600 : FontWeight.w400),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          if (_phone != null) IconButton(tooltip: 'Call', onPressed: _call, icon: const Icon(Icons.call_outlined)),
          IconButton(tooltip: 'Open the chat', onPressed: _openChat, icon: const Icon(Icons.chat_outlined)),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            Text(subject, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, height: 1.25)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: [
                if (!_open) const Pill('Solved', tone: PillTone.blue, icon: Icons.check_circle_outline),
                if (_open && urgent) const Pill('Urgent', tone: PillTone.red, icon: Icons.local_fire_department_outlined),
                if (reason != null) Pill(reason),
                if (_ig) const Pill('Instagram', icon: Icons.camera_alt_outlined),
                if (_open && _t['ai_paused'] == true) const Pill('AI paused', icon: Icons.smart_toy_outlined),
              ],
            ),
            if (summary.isNotEmpty && summary != subject) ...[
              const SizedBox(height: 8),
              Text('AI summary: $summary', style: const TextStyle(color: Brand.textSoft, height: 1.3)),
            ],
            if (!_open) ...[
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: Brand.blueSoft, borderRadius: BorderRadius.circular(12)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      solvedBy == null ? 'Solved' : 'Solved by ${solvedBy == 'You' ? 'you' : solvedBy}',
                      style: const TextStyle(fontWeight: FontWeight.w700, color: Brand.blue),
                    ),
                    if (note.isNotEmpty) ...[const SizedBox(height: 4), Text(note, style: const TextStyle(color: Brand.text))],
                  ],
                ),
              ),
            ],
            if (write && _open) ...[
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: _busy ? null : () => _change({'priority': urgent ? 'normal' : 'urgent'}, urgent ? 'Not urgent now.' : 'Marked urgent.'),
                    icon: Icon(Icons.local_fire_department_outlined, size: 18, color: urgent ? Brand.red : null),
                    label: Text(urgent ? 'Not urgent' : 'Mark urgent'),
                  ),
                  if (_meta.pipeline)
                    OutlinedButton.icon(onPressed: _busy ? null : _toDeal, icon: const Icon(Icons.trending_up, size: 18), label: const Text('Make a deal')),
                ],
              ),
            ],
            // Who has it (a solved ticket says above who solved it)
            if (_open) ...[
              const SizedBox(height: 18),
              const _Heading('Who has it'),
              Row(
                children: [
                  Avatar(owner == null ? '?' : (owner == 'You' ? (app.me?['user']?['name']?.toString() ?? 'You') : owner), size: 34),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      owner == null ? 'No one yet' : (owner == 'You' ? 'You have it' : owner),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontWeight: FontWeight.w600, color: owner == null ? Brand.muted : Brand.text),
                    ),
                  ),
                  if (_meta.assign)
                    TextButton(onPressed: _busy ? null : _give, child: Text(owner == null ? 'Give to' : 'Change'))
                  else if (write && canTakeTicket(_t))
                    TextButton(onPressed: _busy ? null : () => _change({'assignedTo': _meta.me}, 'The ticket is yours.'), child: const Text('Take it')),
                ],
              ),
            ],
            if (_customer == null || facts.isNotEmpty || ticketConnectors(_customer).isNotEmpty) ...[
              const SizedBox(height: 18),
              _Heading('About $first'),
              if (_customer == null)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 6),
                  child: Text('Looking up their bookings, bills and orders…', style: TextStyle(color: Brand.faint)),
                )
              else if (facts.isEmpty && _loadFailed)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 6),
                  child: Text('Could not look them up just now. Pull down to try again.', style: TextStyle(color: Brand.muted)),
                )
              else if (facts.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Text(_nothingYet(ticketConnectors(_customer)), style: const TextStyle(color: Brand.muted)),
                )
              else
                for (final f in facts) _FactRow(fact: f, onTap: f.kind == 'deal' && app.pipelineOn || f.kind == 'bill' ? () => _openFact(f) : null),
            ],
            const SizedBox(height: 18),
            _Heading(
              'The chat',
              trailing: TextButton(onPressed: _openChat, child: const Text('Open the chat')),
            ),
            if (messages == null && _loadFailed)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 6),
                child: Text('Could not load the chat. Pull down to try again, or open the chat.', style: TextStyle(color: Brand.muted)),
              )
            else if (messages == null)
              const Padding(
                padding: EdgeInsets.all(20),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (messages.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 6),
                child: Text('No messages yet.', style: TextStyle(color: Brand.muted)),
              )
            else
              for (final m in messages.length > 12 ? messages.sublist(messages.length - 12) : messages) _Bubble(m),
            if (_error.isNotEmpty) ...[const SizedBox(height: 10), Text(_error, style: const TextStyle(color: Brand.red))],
          ],
        ),
      ),
      bottomNavigationBar: KeyboardBar.wrap(write ? _bottom(windowOpen, messages != null) : null),
    );
  }

  String _nothingYet(Set<String> connectors) {
    final kinds = [
      if (connectors.contains('salon')) 'bookings or bills',
      if (connectors.contains('ecommerce')) 'orders',
      if (connectors.contains('pipeline')) 'open deals',
    ];
    if (kinds.isEmpty) return 'Nothing saved about this customer yet.';
    return 'No ${kinds.join(' or ').replaceAll(' or or ', ' or ')} for this customer yet.';
  }

  Widget _bottom(bool windowOpen, bool loaded) {
    final solved = !_open;
    return SafeArea(
      top: false,
      child: Container(
        decoration: const BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: Brand.line)),
        ),
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (!solved && loaded && windowOpen)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _reply,
                        minLines: 1,
                        maxLines: 4,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: InputDecoration(
                          hintText: 'Reply to ${_name.split(' ').first}',
                          isDense: true,
                          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(22)),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.filled(
                      tooltip: 'Send',
                      onPressed: _sending ? null : _send,
                      icon: _sending
                          ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : const Icon(Icons.send),
                    ),
                  ],
                ),
              )
            // Only judged from a chat that loaded: a failed load says nothing about the 24 hours
            else if (!solved && loaded && !_loadFailed)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  _ig
                      ? 'Instagram lets you reply only soon after the customer\'s last message. Open the chat when they write again.'
                      : 'More than 24 hours since they last wrote: open the chat to send a template.',
                  style: const TextStyle(fontSize: 12.5, color: Brand.muted),
                ),
              ),
            if (!solved)
              FilledButton.icon(onPressed: _busy ? null : _solve, icon: const Icon(Icons.check_circle_outline), label: const Text('Mark solved'))
            else
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _busy ? null : () => _change({'status': 'open'}, 'Ticket opened again.'),
                      icon: const Icon(Icons.replay),
                      label: const Text('Open again', maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                  ),
                  if (widget.canNext) ...[
                    const SizedBox(width: 8),
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: () => Navigator.pop(context, 'next'),
                        icon: const Icon(Icons.arrow_forward),
                        label: const Text('Next ticket', maxLines: 1, overflow: TextOverflow.ellipsis),
                      ),
                    ),
                  ],
                ],
              ),
          ],
        ),
      ),
    );
  }
}

/// "What did you do?" before marking a ticket solved: the dialog keeps its own text box (one freed while the dialog
/// is still closing breaks it). Returns the note ('' for none), or null for Back.
class _SolveDialog extends StatefulWidget {
  const _SolveDialog();
  @override
  State<_SolveDialog> createState() => _SolveDialogState();
}

class _SolveDialogState extends State<_SolveDialog> {
  final _note = TextEditingController();

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Mark solved'),
    content: TextField(
      controller: _note,
      maxLength: 500,
      minLines: 2,
      maxLines: 4,
      autofocus: true,
      decoration: const InputDecoration(labelText: 'What did you do? (not a must)', hintText: 'Like: Sent a new bill, refund given'),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Back')),
      FilledButton(onPressed: () => Navigator.pop(context, _note.text.trim()), child: const Text('Mark solved')),
    ],
  );
}

class _Heading extends StatelessWidget {
  const _Heading(this.text, {this.trailing});
  final String text;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 6),
    child: Row(
      children: [
        Expanded(
          child: Text(
            text,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: Brand.blue),
          ),
        ),
        ?trailing,
      ],
    ),
  );
}

class _FactRow extends StatelessWidget {
  const _FactRow({required this.fact, this.onTap});
  final TicketFact fact;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final icon = switch (fact.kind) {
      'booking' => Icons.event_outlined,
      'bill' => Icons.receipt_long_outlined,
      'order' => Icons.shopping_bag_outlined,
      _ => Icons.trending_up,
    };
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 36,
              height: 36,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: fact.alert ? Brand.redSoft : Brand.blueSoft, borderRadius: BorderRadius.circular(10)),
              child: Icon(icon, size: 19, color: fact.alert ? Brand.red : Brand.blue),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    fact.label,
                    style: const TextStyle(fontSize: 12, color: Brand.muted, fontWeight: FontWeight.w600),
                  ),
                  Text(
                    fact.title,
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: fact.alert ? Brand.red : Brand.text),
                  ),
                  if (fact.line.isNotEmpty) Text(fact.line, style: const TextStyle(fontSize: 13, color: Brand.textSoft)),
                ],
              ),
            ),
            if (onTap != null)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Icon(Icons.chevron_right, color: Brand.faint),
              ),
          ],
        ),
      ),
    );
  }
}

/// A message, small, like the chat's.
class _Bubble extends StatelessWidget {
  const _Bubble(this.m);
  final Map<String, dynamic> m;

  @override
  Widget build(BuildContext context) {
    final mine = m['sender_type'] != 'contact';
    var text = messageText(m['body']).trim();
    if (text == '[Media Attachment]') text = '';
    if (text.isEmpty && '${m['media_url'] ?? ''}'.isNotEmpty) text = '📎 A file';
    if (text.isEmpty) text = '…';
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 3),
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.78),
        padding: const EdgeInsets.fromLTRB(11, 7, 11, 6),
        decoration: BoxDecoration(color: mine ? Brand.bubble : Brand.page, borderRadius: BorderRadius.circular(12)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: Text(text, style: const TextStyle(fontSize: 14.5, color: Brand.text, height: 1.3)),
            ),
            const SizedBox(height: 2),
            Text(formatWhen('${m['created_at']}'), style: const TextStyle(fontSize: 11, color: Brand.faint)),
          ],
        ),
      ),
    );
  }
}

/// Make a Sales Pipeline deal from a ticket (like the web's Make a deal).
class TicketToDealScreen extends StatefulWidget {
  const TicketToDealScreen({super.key, required this.ticket, required this.stages, required this.team, required this.canAssign});
  final Map<String, dynamic> ticket;
  final List<Map<String, dynamic>> stages, team;
  final bool canAssign;
  @override
  State<TicketToDealScreen> createState() => _TicketToDealScreenState();
}

class _TicketToDealScreenState extends State<TicketToDealScreen> {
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

  @override
  void dispose() {
    _title.dispose();
    _value.dispose();
    super.dispose();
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
            children: [
              for (final s in widget.stages)
                ChoiceChip(label: Text('${s['name']}'), selected: _stage == s['id'], onSelected: (_) => setState(() => _stage = '${s['id']}')),
            ],
          ),
        if (widget.canAssign && widget.team.isNotEmpty) ...[
          const SizedBox(height: 16),
          const Text('Who owns the deal', style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              // Never a viewer or someone set to "only look" (the server refuses them as a deal's owner)
              for (final u in widget.team.where((u) => u['canReply'] != false))
                ChoiceChip(label: Text('${u['name']}'), selected: _owner == u['id'], onSelected: (_) => setState(() => _owner = '${u['id']}')),
            ],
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
          icon: _busy
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : const Icon(Icons.trending_up),
          label: const Text('Make the deal'),
        ),
      ],
    ),
  );
}

/// Raise a ticket from a chat (like the web's Raise ticket in the chat header): what the customer needs (filled from
/// their last message), urgent or not, and for managers who should have it. Returns the new ticket, or null.
Future<Map<String, dynamic>?> raiseTicket(BuildContext context, {required String conversationId, required List<Map<String, dynamic>> messages}) async {
  final app = AppScope.read(context);
  final subject = TextEditingController(text: ticketSubjectFrom(messages));
  var urgent = false;
  var busy = false;
  String error = '';
  final made = await showModalBottomSheet<Map<String, dynamic>>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheet) => StatefulBuilder(
      builder: (sheet, setSheet) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheet).bottom),
        child: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Raise a ticket', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                const Text(
                  'For something the team has to sort out. It stays open in Tickets until someone marks it solved.',
                  style: TextStyle(color: Brand.muted),
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: subject,
                  autofocus: true,
                  maxLength: 120,
                  minLines: 1,
                  maxLines: 3,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: const InputDecoration(labelText: 'What does the customer need?', hintText: 'Like: Wants a refund for a cancelled booking'),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  value: urgent,
                  activeThumbColor: Colors.white,
                  activeTrackColor: Brand.red,
                  onChanged: (v) => setSheet(() => urgent = v),
                  title: const Text('Urgent', style: TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: const Text('Shows first in Tickets'),
                ),
                if (error.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(error, style: const TextStyle(color: Brand.red)),
                  ),
                FilledButton.icon(
                  onPressed: busy
                      ? null
                      : () async {
                          final text = subject.text.trim();
                          if (text.length < 3) return setSheet(() => error = 'Write what the customer needs, in a few words.');
                          setSheet(() {
                            busy = true;
                            error = '';
                          });
                          try {
                            final data = await app.ask('/api/tickets', {
                              'organizationId': app.orgId,
                              'conversationId': conversationId,
                              'subject': text,
                              'priority': urgent ? 'urgent' : 'normal',
                            });
                            if (sheet.mounted) {
                              Navigator.pop(sheet, {...Map<String, dynamic>.from(data['ticket'] as Map? ?? const {}), 'existing': data['existing'] == true});
                            }
                          } catch (e) {
                            if (sheet.mounted) {
                              setSheet(() {
                                busy = false;
                                error = '$e'.replaceFirst('Exception: ', '');
                              });
                            }
                          }
                        },
                  icon: const Icon(Icons.confirmation_number_outlined),
                  label: const Text('Raise ticket'),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
  // (The controller is left to the sheet: disposing it while the sheet slides away breaks the text box.)
  if (made == null) return null;
  app.load('tickets', '/api/tickets', force: true);
  if (context.mounted) toast(context, made['existing'] == true ? 'This chat already has an open ticket.' : 'Ticket raised. It is in Tickets.');
  return made;
}
