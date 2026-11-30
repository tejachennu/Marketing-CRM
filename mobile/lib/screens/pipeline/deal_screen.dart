import 'package:flutter/material.dart';

import '../../data/app_state.dart';
import '../../data/format.dart';
import '../../data/pipeline_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import 'pipeline_parts.dart';

/// One deal: talk to the customer, who has the deal and who has their chat (give both to a teammate in one step), the
/// stage, won / lost / on hold, the next follow-up, tasks, a note of what happened, products and the history.
class DealScreen extends StatefulWidget {
  const DealScreen({super.key, required this.dealId, this.preview});
  final String dealId;

  /// The deal as the list had it, shown while the full one loads.
  final Map<String, dynamic>? preview;
  @override
  State<DealScreen> createState() => _DealScreenState();
}

class _DealScreenState extends State<DealScreen> {
  late Map<String, dynamic>? _deal = widget.preview;
  List<Map<String, dynamic>> _history = const [];
  List<Map<String, dynamic>> _tasks = const [];
  Map<String, dynamic>? _products;
  String? _conversationId;
  String? _chatOwner;
  bool _hasChatOwner = false;
  bool _loaded = false;
  String _error = '';
  String _busy = '';
  String _kind = 'note';
  final _note = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    try {
      final q = {'organizationId': app.orgId};
      final results = await Future.wait([
        app.backend.get('/api/pipeline/leads/${widget.dealId}', q),
        app.backend.get('/api/pipeline/tasks', {...q, 'leadId': widget.dealId}).catchError((_) => <String, dynamic>{}),
        app.backend.get('/api/pipeline/leads/${widget.dealId}/products', q).catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      final data = results[0];
      setState(() {
        _deal = Map<String, dynamic>.from(data['lead'] as Map);
        _history = [for (final h in (data['history'] as List? ?? const [])) Map<String, dynamic>.from(h as Map)];
        _conversationId = data['conversationId'] as String?;
        _hasChatOwner = data.containsKey('chatOwner') && _conversationId != null;
        _chatOwner = data['chatOwner'] as String?;
        _tasks = [for (final t in (results[1]['tasks'] as List? ?? const [])) Map<String, dynamic>.from(t as Map)];
        _products = results[2].isEmpty ? null : results[2];
        _loaded = true;
        _error = '';
      });
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  /// Change the deal; then everything again (history, chat owner).
  Future<bool> _change(Map<String, dynamic> body, String done, {String key = 'save'}) async {
    final app = AppScope.read(context);
    setState(() => _busy = key);
    try {
      final data = await app.ask('/api/pipeline/leads/${widget.dealId}', body, method: 'PATCH');
      if (!mounted) return false;
      final chats = (data['chatsMoved'] as num?)?.toInt() ?? 0;
      toast(context, chats > 0 ? '$done The chat went too.' : done);
      await _load();
      return true;
    } catch (e) {
      if (mounted) toast(context, '$e');
      return false;
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _give(PipelineBoot boot) async {
    final choice = await pickPerson(context, boot: boot, current: _deal?['assigned_to'], chatSwitch: _conversationId != null);
    if (choice == null || choice.to == _deal?['assigned_to']) return;
    await _change({'assigned_to': choice.to, 'with_chat': choice.withChat}, choice.to == null ? 'Nobody has this deal now.' : 'Given to ${boot.who(choice.to)}.', key: 'owner');
  }

  /// The chat goes to whoever has the deal.
  Future<void> _chatToOwner(PipelineBoot boot) async {
    final owner = _deal?['assigned_to'];
    if (_conversationId == null || owner == null) return;
    final app = AppScope.read(context);
    setState(() => _busy = 'chat');
    try {
      await app.ask('/api/conversations', {'conversationId': _conversationId, 'assignedTo': owner}, method: 'PATCH');
      if (!mounted) return;
      toast(context, 'The chat is now with ${boot.who(owner)}.');
      await _load();
    } catch (e) {
      if (mounted) toast(context, '$e');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _close(String how) async {
    final note = TextEditingController();
    String? reason;
    DateTime? day;
    final go = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheet) => StatefulBuilder(
        builder: (sheet, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + MediaQuery.viewInsetsOf(sheet).bottom),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(how == 'won' ? 'Mark as won' : 'Why was it lost?', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
                if (how == 'lost')
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [for (final r in lostReasons) ChoiceChip(label: Text(r), selected: reason == r, onSelected: (_) => setSheet(() => reason = r))],
                  ),
                const SizedBox(height: 8),
                TextField(controller: note, maxLength: 200, decoration: InputDecoration(labelText: how == 'won' ? 'A note, like "Paid advance" (not a must)' : 'Anything to add (not a must)')),
                OutlinedButton.icon(
                  icon: const Icon(Icons.event),
                  label: Text(day == null ? '${how == 'won' ? 'Won' : 'Lost'} today (tap to change)' : '${how == 'won' ? 'Won' : 'Lost'} on ${formatDay(day!)}'),
                  onPressed: () async {
                    final today = istNow();
                    final created = DateTime.tryParse('${_deal?['created_at'] ?? ''}');
                    final first = created == null ? DateTime(2000) : toIst(created);
                    final picked = await showDatePicker(context: sheet, initialDate: day ?? today, firstDate: DateTime(first.year, first.month, first.day), lastDate: today);
                    if (picked != null) setSheet(() => day = picked);
                  },
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: how == 'lost' && reason == null ? null : () => Navigator.pop(sheet, true),
                  child: Text(how == 'won' ? 'Mark as won' : 'Mark as lost'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    final text = note.text.trim();
    note.dispose();
    if (go != true || !mounted) return;
    final full = how == 'lost' ? [reason, if (text.isNotEmpty) text].join(': ') : text;
    String two(int v) => v.toString().padLeft(2, '0');
    await _change({
      'status': how,
      'reason': full,
      if (day != null) 'closed_on': '${day!.year}-${two(day!.month)}-${two(day!.day)}',
    }, how == 'won' ? 'Marked as won. Well done!' : 'Marked as lost.', key: 'status');
  }

  Future<void> _pickFollowUp() async {
    final now = istNow();
    final date = await showDatePicker(context: context, initialDate: now.add(const Duration(days: 1)), firstDate: DateTime(now.year, now.month, now.day), lastDate: now.add(const Duration(days: 365)));
    if (date == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: const TimeOfDay(hour: 10, minute: 30));
    if (time == null || !mounted) return;
    await _change({'next_follow_up_at': fromIst(date, time.hour, time.minute).toIso8601String()}, 'Follow-up set.', key: 'follow');
  }

  Future<void> _saveNote() async {
    final text = _note.text.trim();
    if (text.isEmpty) return;
    final app = AppScope.read(context);
    setState(() => _busy = 'note');
    try {
      await app.ask('/api/pipeline/leads/${widget.dealId}/activities', {'type': _kind, 'content': text});
      if (!mounted) return;
      _note.clear();
      FocusScope.of(context).unfocus();
      toast(context, '${activityLabels[_kind]} saved.');
      await _load();
    } catch (e) {
      if (mounted) toast(context, '$e');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _addTask(PipelineBoot boot) async {
    final title = TextEditingController();
    var kind = 'call';
    var when = 'tomorrow';
    String? owner = boot.me;
    final go = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheet) => StatefulBuilder(
        builder: (sheet, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 16 + MediaQuery.viewInsetsOf(sheet).bottom),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Add a task', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
                TextField(controller: title, autofocus: true, maxLength: 200, decoration: const InputDecoration(labelText: 'What needs doing?', hintText: 'Like: Call about the price')),
                Wrap(spacing: 8, runSpacing: 8, children: [for (final (id, label) in taskKinds) ChoiceChip(label: Text(label), selected: kind == id, onSelected: (_) => setSheet(() => kind = id))]),
                const SizedBox(height: 12),
                const Text('When', style: TextStyle(fontWeight: FontWeight.w600)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final (id, label) in [...followPresets, ('none', 'No time')]) ChoiceChip(label: Text(label), selected: when == id, onSelected: (_) => setSheet(() => when = id)),
                  ],
                ),
                if (boot.canAssign) ...[
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: owner,
                    decoration: const InputDecoration(labelText: 'For'),
                    items: [for (final m in boot.team) DropdownMenuItem(value: '${m['id']}', child: Text(m['id'] == boot.me ? 'Me' : '${m['full_name'] ?? m['email']}'))],
                    onChanged: (v) => setSheet(() => owner = v),
                  ),
                ],
                const SizedBox(height: 16),
                FilledButton(onPressed: () => Navigator.pop(sheet, true), child: const Text('Add task')),
              ],
            ),
          ),
        ),
      ),
    );
    final text = title.text.trim();
    title.dispose();
    if (go != true || text.isEmpty || !mounted) return;
    final app = AppScope.read(context);
    try {
      await app.ask('/api/pipeline/tasks', {
        'leadId': widget.dealId,
        'title': text,
        'kind': kind,
        'due_at': when == 'none' ? null : followUpPreset(when, DateTime.now()).toIso8601String(),
        if (boot.canAssign) 'assigned_to': owner,
      });
      if (!mounted) return;
      toast(context, 'Task added.');
      await _load();
      app.load('pipeline_tasks', '/api/pipeline/tasks', query: const {'status': 'open'}, force: true);
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  Future<void> _tick(Map<String, dynamic> task) async {
    final app = AppScope.read(context);
    try {
      await app.ask('/api/pipeline/tasks', {'taskId': task['id'], 'done': task['done_at'] == null}, method: 'PATCH');
      if (!mounted) return;
      await _load();
      app.load('pipeline_tasks', '/api/pipeline/tasks', query: const {'status': 'open'}, force: true);
    } catch (e) {
      if (mounted) toast(context, '$e');
    }
  }

  Widget _section(String title, {Widget? trailing}) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 18, 16, 8),
    child: Row(
      children: [
        Expanded(child: Text(title.toUpperCase(), style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, letterSpacing: 0.4, color: Brand.muted))),
        if (trailing != null) Flexible(child: Align(alignment: Alignment.centerRight, child: trailing)),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final boot = PipelineBoot.of(app);
    final deal = _deal;
    if (deal == null) {
      return Scaffold(appBar: AppBar(title: const Text('Deal')), body: Center(child: _error.isNotEmpty ? Padding(padding: const EdgeInsets.all(24), child: Text(_error, textAlign: TextAlign.center)) : const CircularProgressIndicator()));
    }
    final status = '${deal['status'] ?? 'active'}';
    final open = status == 'active';
    final owner = deal['assigned_to'];
    final stageIndex = boot.stages.indexWhere((s) => s['id'] == deal['pipeline_stage_id']);
    final chatElsewhere = _hasChatOwner && owner != null && _chatOwner != owner;
    final openTasks = _tasks.where((t) => t['done_at'] == null).toList();
    final doneTasks = _tasks.where((t) => t['done_at'] != null).toList();
    final lines = [for (final l in (_products?['items'] as List? ?? const [])) Map<String, dynamic>.from(l as Map)];
    final quotes = [for (final q in (_products?['quotes'] as List? ?? const [])) Map<String, dynamic>.from(q as Map)];

    return Scaffold(
      backgroundColor: Brand.page,
      appBar: AppBar(title: Text('${deal['title'] ?? 'Deal'}', maxLines: 1, overflow: TextOverflow.ellipsis)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.only(bottom: 32),
          children: [
            // Value, customer, talk to them
            Container(
              color: Colors.white,
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(dealCustomer(deal), style: const TextStyle(fontSize: 15, color: Brand.muted, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 2),
                  Text(deal['value'] == null ? 'No value yet' : dealMoney(deal['value']), style: TextStyle(fontSize: deal['value'] == null ? 18 : 28, fontWeight: FontWeight.w700, color: deal['value'] == null ? Brand.faint : Brand.text)),
                  if (DateTime.tryParse('${deal['created_at']}') != null) Text('Came in on ${formatDay(toIst(DateTime.parse('${deal['created_at']}')))}', style: const TextStyle(fontSize: 12.5, color: Brand.faint)),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(child: FilledButton.icon(onPressed: () => openCustomerChat(context, app, deal, _conversationId), icon: const Icon(Icons.chat_outlined), label: Text(_conversationId != null ? 'Chat' : 'WhatsApp'))),
                      const SizedBox(width: 8),
                      Expanded(child: OutlinedButton.icon(onPressed: () => callCustomer(context, dealPhone(deal)), icon: const Icon(Icons.call_outlined), label: const Text('Call'))),
                    ],
                  ),
                ],
              ),
            ),

            // Who has the deal, and who has the chat
            _section('Who has it'),
            Container(
              color: Colors.white,
              child: Column(
                children: [
                  ListTile(
                    leading: owner == null ? const CircleAvatar(backgroundColor: Brand.page, child: Icon(Icons.person_off_outlined, color: Brand.faint)) : Avatar(boot.who(owner), size: 40),
                    title: Text(boot.who(owner), style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: const Text('Has the deal'),
                    trailing: boot.canAssign
                        ? OutlinedButton(onPressed: _busy.isNotEmpty ? null : () => _give(boot), child: Text(_busy == 'owner' ? 'Giving…' : 'Give to'))
                        : null,
                  ),
                  if (_hasChatOwner)
                    ListTile(
                      leading: const CircleAvatar(backgroundColor: Brand.blueSoft, child: Icon(Icons.forum_outlined, color: Brand.blue)),
                      title: Text(_chatOwner == null ? 'Nobody has the chat' : 'Chat with ${boot.who(_chatOwner)}'),
                      subtitle: Text(chatElsewhere ? 'Not the same person as the deal' : 'The customer\'s WhatsApp chat'),
                      trailing: chatElsewhere && boot.canAssign
                          ? TextButton(onPressed: _busy.isNotEmpty ? null : () => _chatToOwner(boot), child: Text(_busy == 'chat' ? 'Giving…' : 'Give to ${boot.who(owner)}'))
                          : null,
                    ),
                ],
              ),
            ),

            // Stage, or how it closed
            _section(open ? 'Stage' : 'Closed'),
            if (!open)
              Container(
                color: Colors.white,
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        [statusLabels[status] ?? status, if (deal['won_at'] != null) formatWhen('${deal['won_at']}'), if (deal['lost_at'] != null) formatWhen('${deal['lost_at']}'), if ('${deal['won_lost_reason'] ?? ''}'.isNotEmpty) '${deal['won_lost_reason']}'].join(' · '),
                        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                      ),
                    ),
                    if (boot.canWrite) OutlinedButton.icon(onPressed: _busy.isNotEmpty ? null : () => _change({'status': 'active'}, 'Deal reopened.', key: 'status'), icon: const Icon(Icons.replay), label: const Text('Reopen')),
                  ],
                ),
              )
            else ...[
              SizedBox(
                height: 48,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  children: [
                    for (var i = 0; i < boot.stages.length; i++) ...[
                      if (i > 0) const SizedBox(width: 6),
                      ChoiceChip(
                        avatar: i < stageIndex ? const Icon(Icons.check, size: 16) : null,
                        label: Text('${boot.stages[i]['name']}'),
                        selected: i == stageIndex,
                        onSelected: !boot.canWrite || i == stageIndex || _busy.isNotEmpty ? null : (_) => _change({'pipeline_stage_id': boot.stages[i]['id']}, 'Moved to ${boot.stages[i]['name']}.', key: 'stage'),
                      ),
                    ],
                  ],
                ),
              ),
              if (boot.canWrite)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                  child: Row(
                    children: [
                      Expanded(child: OutlinedButton.icon(onPressed: _busy.isNotEmpty ? null : () => _close('won'), icon: const Icon(Icons.emoji_events_outlined), label: const Text('Won'))),
                      const SizedBox(width: 8),
                      Expanded(child: OutlinedButton.icon(onPressed: _busy.isNotEmpty ? null : () => _close('lost'), icon: const Icon(Icons.block), label: const Text('Lost'))),
                      const SizedBox(width: 8),
                      Expanded(child: OutlinedButton(onPressed: _busy.isNotEmpty ? null : () => _change({'status': 'on_hold'}, 'Put on hold.', key: 'status'), child: const Text('On hold', maxLines: 1))),
                    ],
                  ),
                ),

              // Next follow-up
              _section('Next follow-up', trailing: FollowPill(deal['next_follow_up_at'] as String?, empty: 'Not set')),
              if (boot.canWrite)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final (id, label) in followPresets)
                        ActionChip(label: Text(label), onPressed: _busy.isNotEmpty ? null : () => _change({'next_follow_up_at': followUpPreset(id, DateTime.now()).toIso8601String()}, 'Follow-up set.', key: 'follow')),
                      ActionChip(avatar: const Icon(Icons.event, size: 16), label: const Text('Pick'), onPressed: _busy.isNotEmpty ? null : _pickFollowUp),
                      if (deal['next_follow_up_at'] != null) ActionChip(label: const Text('Clear'), onPressed: _busy.isNotEmpty ? null : () => _change({'next_follow_up_at': null}, 'Follow-up cleared.', key: 'follow')),
                    ],
                  ),
                ),
            ],

            // Tasks
            _section('Tasks${openTasks.isEmpty ? '' : ' · ${openTasks.length}'}', trailing: boot.canWrite ? TextButton.icon(onPressed: () => _addTask(boot), icon: const Icon(Icons.add, size: 18), label: const Text('Add a task')) : null),
            if (!_loaded)
              const Padding(padding: EdgeInsets.all(16), child: LinearProgressIndicator())
            else if (_tasks.isEmpty)
              const Padding(padding: EdgeInsets.symmetric(horizontal: 16), child: Text('No tasks. Add one to get a reminder when it is time.', style: TextStyle(color: Brand.muted)))
            else
              Container(
                color: Colors.white,
                child: Column(
                  children: [
                    for (final t in [...openTasks, ...doneTasks])
                      ListTile(
                        leading: IconButton(
                          tooltip: t['done_at'] == null ? 'Mark done' : 'Not done yet',
                          onPressed: boot.canWrite ? () => _tick(t) : null,
                          icon: Icon(t['done_at'] == null ? Icons.radio_button_unchecked : Icons.check_circle, color: Brand.blue),
                        ),
                        title: Text('${t['title']}', style: TextStyle(decoration: t['done_at'] != null ? TextDecoration.lineThrough : null, color: t['done_at'] != null ? Brand.faint : Brand.text)),
                        subtitle: t['done_at'] != null
                            ? null
                            : Padding(
                                padding: const EdgeInsets.only(top: 4),
                                child: Wrap(spacing: 8, runSpacing: 4, children: [FollowPill(t['due_at'] as String?, empty: 'No time'), if ('${t['assigned_to']}' != boot.me) OwnerTag(boot.who(t['assigned_to']))]),
                              ),
                      ),
                  ],
                ),
              ),

            // Note what happened
            if (boot.canWrite) ...[
              _section('Note what happened'),
              Container(
                color: Colors.white,
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Wrap(spacing: 8, runSpacing: 8, children: [for (final (id, label) in activityKinds) ChoiceChip(label: Text(label), selected: _kind == id, onSelected: (_) => setState(() => _kind = id))]),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _note,
                      minLines: 2,
                      maxLines: 5,
                      maxLength: 4000,
                      decoration: InputDecoration(hintText: _kind == 'call' ? 'What was said on the call?' : _kind == 'meeting' ? 'How did the meeting go?' : 'Write a note…'),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: FilledButton(onPressed: _busy == 'note' ? null : _saveNote, child: Text(_busy == 'note' ? 'Saving…' : 'Save ${activityLabels[_kind]!.toLowerCase()}')),
                    ),
                  ],
                ),
              ),
            ],

            // Products and quotes (made on the website)
            if (lines.isNotEmpty || quotes.isNotEmpty) ...[
              _section('Products and quotes'),
              Container(
                color: Colors.white,
                child: Column(
                  children: [
                    for (final l in lines)
                      ListTile(
                        dense: true,
                        title: Text('${l['name']}'),
                        subtitle: Text('${l['quantity']} × ${dealMoney(l['price'])}${(l['gst_rate'] as num? ?? 0) > 0 ? ' · GST ${l['gst_rate']}%' : ''}'),
                      ),
                    if (lines.isNotEmpty)
                      ListTile(
                        dense: true,
                        title: const Text('Total', style: TextStyle(fontWeight: FontWeight.w700)),
                        trailing: Text(dealMoney((_products?['totals'] as Map?)?['total']), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                      ),
                    for (final q in quotes)
                      ListTile(
                        dense: true,
                        leading: const Icon(Icons.description_outlined),
                        title: Text('${q['number']} · ${dealMoney(q['total'])}'),
                        subtitle: Text(q['status'] == 'accepted' ? 'Accepted' : q['status'] == 'declined' ? 'Declined' : q['viewed_at'] != null ? 'Opened by the customer' : 'Waiting for answer'),
                      ),
                  ],
                ),
              ),
            ],

            // History
            _section('History'),
            if (_history.isEmpty)
              const Padding(padding: EdgeInsets.symmetric(horizontal: 16), child: Text('Nothing yet.', style: TextStyle(color: Brand.muted)))
            else
              Container(
                color: Colors.white,
                child: Column(
                  children: [
                    for (final h in _history)
                      ListTile(
                        dense: true,
                        leading: Icon(
                          switch ('${h['type']}') { 'call' => Icons.call_outlined, 'whatsapp' => Icons.chat_outlined, 'meeting' => Icons.groups_outlined, 'assignment' => Icons.person_add_alt, 'stage_change' => Icons.drive_file_move_outline, 'status_change' => Icons.flag_outlined, 'task' => Icons.task_alt, 'follow_up' => Icons.alarm, _ => Icons.notes },
                          color: Brand.muted,
                        ),
                        title: Text('${h['content'] ?? ''}'),
                        subtitle: Text('${activityLabels['${h['type']}'] ?? h['type']} · ${h['by'] ?? ''} · ${formatWhen('${h['created_at']}')}', style: const TextStyle(fontSize: 12)),
                      ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
