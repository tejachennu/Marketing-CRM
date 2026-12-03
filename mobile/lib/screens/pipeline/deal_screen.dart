import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollCacheExtent;

import '../../data/app_state.dart';
import '../../data/format.dart';
import '../../data/pipeline_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import '../../data/team_logic.dart' show firstName;
import 'pipeline_parts.dart';
import 'deal_categories_screen.dart';
import '../chats/chat_parts.dart' show chatDayLabel;

/// One deal, like a WhatsApp chat (owner, 3 Dec 2026: "WhatsApp chatting laga vundali simple ga, motham user info and
/// details okkade vundali, flow of events"): the customer in the top bar (tap: every detail on one page, like a
/// contact's page), a pinned line with the stage and the next follow-up, what happened as a chat (notes and calls as
/// messages, what the app did as small grey lines, open tasks at the end), and a typing bar to note what happened.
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
  // The AI's last summary of this deal (as the website: /api/ai/summarize)
  Map<String, dynamic>? _ai;
  // The business's deal categories (from the pipeline settings)
  List<Map<String, dynamic>> _categories = const [];
  String? _conversationId;
  String? _chatOwner;
  bool _hasChatOwner = false;
  // 'instagram' for a lead from Instagram (its chat is an Instagram chat)
  String _chatChannel = 'whatsapp';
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
    _changes.dispose();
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
        app.backend.get('/api/ai/summarize', {'leadId': widget.dealId}).catchError((_) => <String, dynamic>{}),
        app.backend.get('/api/pipeline/settings', q).catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      final data = results[0];
      setState(() {
        _deal = Map<String, dynamic>.from(data['lead'] as Map);
        _history = [for (final h in (data['history'] as List? ?? const [])) Map<String, dynamic>.from(h as Map)];
        _conversationId = data['conversationId'] as String?;
        _hasChatOwner = data.containsKey('chatOwner') && _conversationId != null;
        _chatOwner = data['chatOwner'] as String?;
        _chatChannel = data['chatChannel'] == 'instagram' || dealFromInstagram(_deal!) ? 'instagram' : 'whatsapp';
        _tasks = [for (final t in (results[1]['tasks'] as List? ?? const [])) Map<String, dynamic>.from(t as Map)];
        _products = results[2].isEmpty ? null : results[2];
        final analyses = results[3]['analyses'] as List? ?? const [];
        if (analyses.isNotEmpty && analyses.first is Map) _ai = Map<String, dynamic>.from(analyses.first as Map);
        if (results[4].isNotEmpty) _categories = readCategories((results[4]['settings'] as Map?)?['categories']);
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
    final choice = await pickPerson(context, boot: boot, current: _deal?['assigned_to'], chatSwitch: _conversationId != null, chatName: _chatChannel == 'instagram' ? 'Instagram' : 'WhatsApp');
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
    // (Not freed here: the dialog still draws this text box while it slides away; it goes with the dialog.)
    if (go != true || !mounted) return;
    final full = how == 'lost' ? [reason, if (text.isNotEmpty) text].join(': ') : text;
    String two(int v) => v.toString().padLeft(2, '0');
    await _change({
      'status': how,
      'reason': full,
      if (day != null) 'closed_on': '${day!.year}-${two(day!.month)}-${two(day!.day)}',
    }, how == 'won' ? 'Marked as won. Well done!' : 'Marked as lost.', key: 'status');
  }

  /// Put the deal in a category, then (when it has them) a sub-category.
  Future<void> _pickCategory(PipelineBoot boot) async {
    final deal = _deal;
    if (deal == null) return;
    if (_categories.isEmpty) {
      if (boot.canManage) await _openCategorySetup();
      return;
    }
    Widget sheetTitle(String text) => Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(text, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)));
    final cat = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheet) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            sheetTitle('Which category?'),
            for (final c in _categories)
              ListTile(
                leading: const Icon(Icons.sell_outlined),
                title: Text('${c['name']}'),
                subtitle: (c['subs'] as List).isEmpty ? null : Text((c['subs'] as List).map((s) => '${(s as Map)['name']}').join(', '), maxLines: 1, overflow: TextOverflow.ellipsis),
                trailing: deal['category_id'] == c['id'] ? const Icon(Icons.check, color: Brand.blue) : ((c['subs'] as List).isEmpty ? null : const Icon(Icons.chevron_right)),
                onTap: () => Navigator.pop(sheet, '${c['id']}'),
              ),
            ListTile(leading: const Icon(Icons.block), title: const Text('No category'), onTap: () => Navigator.pop(sheet, '')),
            if (boot.canManage) ListTile(leading: const Icon(Icons.tune), title: const Text('Set up categories'), onTap: () => Navigator.pop(sheet, '__setup')),
          ],
        ),
      ),
    );
    if (cat == null || !mounted) return;
    if (cat == '__setup') return _openCategorySetup();
    if (cat.isEmpty) {
      if (deal['category_id'] != null) await _change({'category_id': null, 'subcategory_id': null}, 'Category removed.', key: 'category');
      return;
    }
    final picked = _categories.firstWhere((c) => c['id'] == cat);
    final subs = (picked['subs'] as List).cast<Map>();
    String? sub;
    if (subs.isNotEmpty) {
      final chosen = await showModalBottomSheet<String>(
        context: context,
        showDragHandle: true,
        isScrollControlled: true,
        builder: (sheet) => SafeArea(
          child: ListView(
            shrinkWrap: true,
            children: [
              sheetTitle('${picked['name']}: which one?'),
              for (final s in subs)
                ListTile(
                  title: Text('${s['name']}'),
                  trailing: deal['subcategory_id'] == s['id'] ? const Icon(Icons.check, color: Brand.blue) : null,
                  onTap: () => Navigator.pop(sheet, '${s['id']}'),
                ),
              ListTile(title: Text('Just ${picked['name']}', style: const TextStyle(color: Brand.textSoft)), onTap: () => Navigator.pop(sheet, '')),
            ],
          ),
        ),
      );
      if (chosen == null || !mounted) return;
      sub = chosen.isEmpty ? null : chosen;
    }
    if (cat == deal['category_id'] && sub == deal['subcategory_id']) return;
    await _change({'category_id': cat, 'subcategory_id': sub}, 'Category saved.', key: 'category');
  }

  Future<void> _openCategorySetup() async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => const DealCategoriesScreen()));
    if (mounted) await _load();
  }

  /// What the deal is about, in a few lines.
  Future<void> _editDescription() async {
    final text = await showDialog<String>(context: context, builder: (_) => _DescriptionDialog(initial: '${_deal?['description'] ?? ''}'));
    if (text == null || !mounted) return;
    if (text == '${_deal?['description'] ?? ''}'.trim()) return;
    await _change({'description': text.isEmpty ? null : text}, text.isEmpty ? 'Description removed.' : 'Description saved.', key: 'description');
  }

  /// Ask the AI to read the chat and the notes and say where the deal stands and what to do next.
  Future<void> _summarize() async {
    final app = AppScope.read(context);
    setState(() => _busy = 'ai');
    try {
      final data = await app.ask('/api/ai/summarize', {'leadId': widget.dealId, 'conversationId': ?_conversationId}, timeout: const Duration(seconds: 90));
      if (!mounted) return;
      final analysis = data['analysis'];
      setState(() => _ai = analysis is Map ? Map<String, dynamic>.from(analysis) : _ai);
    } catch (e) {
      if (mounted) toast(context, '$e');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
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
                    items: [for (final m in boot.takersWith(owner)) DropdownMenuItem(value: '${m['id']}', child: Text(m['id'] == boot.me ? 'Me' : '${m['full_name'] ?? m['email']}'))],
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
    // (Not freed here: the dialog still draws this text box while it slides away; it goes with the dialog.)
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

  /// The follow-up: quick times, a day and time, or none.
  Future<void> _changeFollowUp(Map<String, dynamic> deal) async {
    final pick = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(padding: EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text('Follow up', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
            for (final (id, label) in followPresets) ListTile(leading: const Icon(Icons.schedule), title: Text(label), onTap: () => Navigator.pop(sheet, id)),
            ListTile(leading: const Icon(Icons.event), title: const Text('Pick a day and time'), onTap: () => Navigator.pop(sheet, 'pick')),
            if (deal['next_follow_up_at'] != null) ListTile(leading: const Icon(Icons.alarm_off), title: const Text('No follow-up'), onTap: () => Navigator.pop(sheet, 'clear')),
          ],
        ),
      ),
    );
    if (pick == null || !mounted) return;
    if (pick == 'pick') return _pickFollowUp();
    if (pick == 'clear') {
      await _change({'next_follow_up_at': null}, 'Follow-up cleared.', key: 'follow');
      return;
    }
    await _change({'next_follow_up_at': followUpPreset(pick, DateTime.now()).toIso8601String()}, 'Follow-up set.', key: 'follow');
  }

  // The details page (opened from the top bar) redraws when this screen does
  final _changes = ValueNotifier<int>(0);

  @override
  void setState(VoidCallback fn) {
    super.setState(fn);
    _changes.value++;
  }

  /// Like a WhatsApp contact's page: everything about the deal in one place.
  void _openInfo() {
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => ValueListenableBuilder<int>(
          valueListenable: _changes,
          builder: (ctx, _, _) {
            final deal = _deal;
            if (deal == null) return const Scaffold(body: SizedBox.shrink());
            final boot = PipelineBoot.of(AppScope.of(ctx));
            return Scaffold(
              backgroundColor: Brand.page,
              appBar: AppBar(title: const Text('Deal details')),
              // Every card is built (not only those on screen), so a row further down can always be scrolled to
              body: RefreshIndicator(
                onRefresh: _load,
                child: ListView(padding: const EdgeInsets.only(bottom: 24), scrollCacheExtent: const ScrollCacheExtent.pixels(4000), children: _details(ctx, boot, deal)),
              ),
            );
          },
        ),
      ),
    );
  }

  static IconData _kindIcon(String kind) => switch (kind) {
    'call' => Icons.call_outlined,
    'whatsapp' => Icons.chat_outlined,
    'meeting' => Icons.groups_outlined,
    'email' => Icons.mail_outline,
    'assignment' => Icons.person_add_alt,
    'stage_change' => Icons.linear_scale,
    'status_change' => Icons.flag_outlined,
    'task' => Icons.task_alt,
    'follow_up' => Icons.schedule,
    'creation' => Icons.add_circle_outline,
    'quote' => Icons.description_outlined,
    'products' => Icons.inventory_2_outlined,
    _ => Icons.notes,
  };

  /// What people wrote (note, call, WhatsApp, meeting, email) shows as a message; what the app did (moved, given,
  /// follow-up set, created) as a small grey line in the middle, like WhatsApp's own notes.
  static bool _written(String kind) => const ['note', 'call', 'whatsapp', 'meeting', 'email', 'ai_summary'].contains(kind);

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
    final stageIndex = boot.stageIndex(deal['pipeline_stage_id']);
    final stageName = stageIndex >= 0 && stageIndex < boot.stages.length ? '${boot.stages[stageIndex]['name']}' : '';
    final openTasks = _tasks.where((t) => t['done_at'] == null).toList();
    final busy = _busy.isNotEmpty;
    final subtitle = [
      '${deal['title'] ?? 'Untitled deal'}',
      if (deal['value'] != null) dealMoney(deal['value']),
      open ? stageName : (statusLabels[status] ?? status),
    ].where((t) => t.trim().isNotEmpty).join(' · ');

    // The events, oldest first, with a day chip before each new day; open tasks at the end
    final events = _history.reversed.toList();
    final rows = <Widget>[];
    DateTime? lastDay;
    for (final h in events) {
      final at = DateTime.tryParse('${h['created_at'] ?? ''}');
      if (at != null) {
        final day = DateUtils.dateOnly(toIst(at));
        if (lastDay == null || day != lastDay) {
          rows.add(_DayChip(chatDayLabel(day, DateUtils.dateOnly(istNow()))));
          lastDay = day;
        }
      }
      final kind = '${h['type'] ?? 'note'}';
      rows.add(_written(kind) ? _EventBubble(event: h, icon: _kindIcon(kind), label: activityLabels[kind] ?? 'Note') : _EventLine(event: h, icon: _kindIcon(kind)));
    }
    if (openTasks.isNotEmpty) {
      rows.add(const _DayChip('To do'));
      for (final t in openTasks) {
        rows.add(
          _TaskCard(
            task: t,
            who: '${t['assigned_to']}' == boot.me ? null : boot.who(t['assigned_to']),
            onTick: boot.canWrite && (boot.canAssign || '${t['assigned_to']}' == boot.me || '${t['created_by']}' == boot.me) ? () => _tick(t) : null,
          ),
        );
      }
    }

    return Scaffold(
      backgroundColor: Brand.chatBg,
      appBar: AppBar(
        titleSpacing: 0,
        title: InkWell(
          onTap: _openInfo,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                Avatar(dealCustomer(deal), size: 38),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(dealCustomer(deal), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                      Text(subtitle, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, color: Brand.muted, fontWeight: FontWeight.w400)),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        actions: [
          IconButton(tooltip: 'Chat', onPressed: () => openCustomerChat(context, app, deal, _conversationId, channel: _chatChannel), icon: const Icon(Icons.chat_outlined)),
          IconButton(tooltip: 'Call', onPressed: () => callCustomer(context, dealPhone(deal)), icon: const Icon(Icons.call_outlined)),
          PopupMenuButton<String>(
            tooltip: 'More',
            enabled: !busy,
            onSelected: (v) => switch (v) {
              'info' || 'ai' => _openInfo(),
              'give' => _give(boot),
              'won' => _close('won'),
              'lost' => _close('lost'),
              'hold' => _change({'status': 'on_hold'}, 'Put on hold.', key: 'status'),
              'reopen' => _change({'status': 'active'}, 'Deal reopened.', key: 'status'),
              'task' => _addTask(boot),
              'follow' => _changeFollowUp(deal),
              _ => null,
            },
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'info', child: Text('Deal details')),
              const PopupMenuItem(value: 'ai', child: Text('AI summary')),
              if (boot.canAssign) const PopupMenuItem(value: 'give', child: Text('Give to…')),
              if (boot.canWrite && open) ...[
                const PopupMenuItem(value: 'follow', child: Text('Next follow-up')),
                const PopupMenuItem(value: 'task', child: Text('Add a task')),
                const PopupMenuItem(value: 'won', child: Text('Mark as won')),
                const PopupMenuItem(value: 'lost', child: Text('Mark as lost')),
                const PopupMenuItem(value: 'hold', child: Text('Put on hold')),
              ],
              if (boot.canWrite && !open) const PopupMenuItem(value: 'reopen', child: Text('Reopen')),
            ],
          ),
        ],
      ),
      body: Column(
        children: [
          // The deal could not be fetched: say so, never spin for ever
          if (_error.isNotEmpty && !_loaded)
            Container(
              width: double.infinity,
              color: Brand.redSoft,
              padding: const EdgeInsets.fromLTRB(16, 6, 4, 6),
              child: Row(
                children: [
                  const Expanded(child: Text('Could not load this deal. What you see may be old.', style: TextStyle(color: Brand.red))),
                  TextButton(onPressed: _load, child: const Text('Try again')),
                ],
              ),
            ),
          // Pinned like a WhatsApp pinned message: where the deal is and when to follow up. Tap for everything.
          Material(
            color: Colors.white,
            child: InkWell(
              onTap: _openInfo,
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
                decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Brand.line))),
                child: Row(
                  children: [
                    Icon(open ? Icons.linear_scale : (status == 'won' ? Icons.emoji_events_outlined : Icons.flag_outlined), size: 20, color: Brand.blue),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            open
                                ? (stageName.isEmpty ? 'Open deal' : '$stageName · step ${stageIndex + 1} of ${boot.stages.length}')
                                : '${statusLabels[status] ?? status}${'${deal['won_lost_reason'] ?? ''}'.isEmpty ? '' : ' · ${deal['won_lost_reason']}'}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          if (open) FollowText(deal['next_follow_up_at'] as String?, empty: 'No follow-up set'),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    const Text('Details', style: TextStyle(color: Brand.blue, fontWeight: FontWeight.w600)),
                    const Icon(Icons.chevron_right, color: Brand.blue, size: 20),
                  ],
                ),
              ),
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: _load,
              child: !_loaded && _error.isEmpty && rows.isEmpty
                  ? ListView(children: const [Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))])
                  : rows.isEmpty
                  ? ListView(children: const [Padding(padding: EdgeInsets.all(32), child: Center(child: Text('Nothing has happened yet.', style: TextStyle(color: Brand.muted))))])
                  // Newest at the bottom, like a chat
                  : ListView(reverse: true, padding: const EdgeInsets.fromLTRB(10, 8, 10, 8), children: rows.reversed.toList()),
            ),
          ),
          if (boot.canWrite) _composer() else const SizedBox.shrink(),
        ],
      ),
    );
  }

  /// WhatsApp's typing bar: what kind (note, call, WhatsApp, meeting), the words, send.
  Widget _composer() {
    final saving = _busy == 'note';
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(6, 6, 6, 6),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(
              child: Container(
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(24)),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    PopupMenuButton<String>(
                      tooltip: 'What kind',
                      initialValue: _kind,
                      onSelected: (v) => setState(() => _kind = v),
                      itemBuilder: (_) => [
                        for (final (id, label) in activityKinds)
                          PopupMenuItem(value: id, child: Row(children: [Icon(_kindIcon(id), size: 20, color: Brand.textSoft), const SizedBox(width: 12), Text(label)])),
                      ],
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(12, 12, 6, 12),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(_kindIcon(_kind), size: 22, color: Brand.blue),
                            const Icon(Icons.arrow_drop_down, size: 18, color: Brand.muted),
                          ],
                        ),
                      ),
                    ),
                    Expanded(
                      child: TextField(
                        controller: _note,
                        minLines: 1,
                        maxLines: 5,
                        maxLength: 4000,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: InputDecoration(
                          hintText: _kind == 'call' ? 'What was said on the call?' : _kind == 'meeting' ? 'How did the meeting go?' : _kind == 'whatsapp' ? 'What did they say on WhatsApp?' : 'Note what happened',
                          counterText: '',
                          filled: false,
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          contentPadding: const EdgeInsets.fromLTRB(4, 12, 14, 12),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 6),
            SizedBox(
              width: 48,
              height: 48,
              child: FilledButton(
                style: FilledButton.styleFrom(shape: const CircleBorder(), padding: EdgeInsets.zero),
                onPressed: saving ? null : _saveNote,
                child: saving
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : Icon(Icons.send, semanticLabel: 'Save ${activityLabels[_kind]!.toLowerCase()}'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Move the deal to another stage: the stages as a list, the current one ticked.
  Future<void> _pickStage(PipelineBoot boot, int at) async {
    final picked = await showModalBottomSheet<int>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(padding: EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text('Move to which stage?', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
            for (var i = 0; i < boot.stages.length; i++)
              ListTile(
                leading: CircleAvatar(
                  radius: 14,
                  backgroundColor: i <= at ? Brand.blue : Brand.page,
                  child: Text('${i + 1}', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: i <= at ? Colors.white : Brand.muted)),
                ),
                title: Text('${boot.stages[i]['name']}', style: TextStyle(fontWeight: i == at ? FontWeight.w700 : FontWeight.w500)),
                trailing: i == at ? const Icon(Icons.check, color: Brand.blue) : null,
                onTap: () => Navigator.pop(sheet, i),
              ),
          ],
        ),
      ),
    );
    if (picked == null || picked == at || !mounted) return;
    await _change({'pipeline_stage_id': boot.stages[picked]['id']}, 'Moved to ${boot.stages[picked]['name']}.', key: 'stage');
  }

  /// Everything about the deal (the Details page), like a WhatsApp contact page: the customer on top, then white cards
  /// with one fact per row (icon, a small grey label saying what it is, the value, and what you can do with it).
  List<Widget> _details(BuildContext context, PipelineBoot boot, Map<String, dynamic> deal) {
    final app = AppScope.of(context);
    final status = '${deal['status'] ?? 'active'}';
    final open = status == 'active';
    final owner = deal['assigned_to'];
    final stageIndex = boot.stageIndex(deal['pipeline_stage_id']);
    final stageName = stageIndex >= 0 && stageIndex < boot.stages.length ? '${boot.stages[stageIndex]['name']}' : 'No stage';
    final chatElsewhere = _hasChatOwner && owner != null && _chatOwner != owner;
    final openTasks = _tasks.where((t) => t['done_at'] == null).toList();
    final doneTasks = _tasks.where((t) => t['done_at'] != null).toList();
    final lines = [for (final l in (_products?['items'] as List? ?? const [])) Map<String, dynamic>.from(l as Map)];
    final quotes = [for (final q in (_products?['quotes'] as List? ?? const [])) Map<String, dynamic>.from(q as Map)];
    final created = DateTime.tryParse('${deal['created_at']}');
    final phone = dealPhone(deal) ?? '';
    final busy = _busy.isNotEmpty;
    final write = boot.canWrite && !busy;

    Widget round(IconData icon, String label, VoidCallback? onTap) => Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Column(
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Brand.line)),
                child: Icon(icon, color: Brand.blue),
              ),
              const SizedBox(height: 6),
              Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Brand.blue)),
            ],
          ),
        ),
      ),
    );

    final closedLine = [
      statusLabels[status] ?? status,
      if (deal['won_at'] != null) formatDay(toIst(DateTime.parse('${deal['won_at']}'))),
      if (deal['lost_at'] != null) formatDay(toIst(DateTime.parse('${deal['lost_at']}'))),
    ].join(' on ');

    return [
      // The customer
      _InfoCard(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 20, 16, 8),
            child: Column(
              children: [
                Avatar(dealCustomer(deal), size: 88),
                const SizedBox(height: 12),
                Text(dealCustomer(deal), textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
                if (phone.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(showPhone(phone), style: const TextStyle(fontSize: 15, color: Brand.muted)),
                ],
                const SizedBox(height: 10),
                Row(
                  children: [
                    round(Icons.chat_outlined, 'Chat', () => openCustomerChat(context, app, deal, _conversationId, channel: _chatChannel)),
                    round(Icons.call_outlined, 'Call', phone.isEmpty ? null : () => callCustomer(context, phone)),
                    if (boot.canAssign) round(Icons.person_add_alt, 'Give', busy ? null : () => _give(boot)),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),

      // What the AI makes of the deal (it reads the WhatsApp chat and the notes)
      _InfoCard(
        title: 'AI summary',
        trailing: TextButton.icon(
          onPressed: busy ? null : _summarize,
          icon: _busy == 'ai' ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_awesome, size: 18),
          label: Text(_busy == 'ai' ? 'Reading…' : (_ai == null ? 'Summarize' : 'Refresh')),
        ),
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
            child: _ai == null
                ? const Text('Reads the WhatsApp chat and the notes, then says where the deal stands and what to do next.', style: TextStyle(color: Brand.muted, height: 1.35))
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if ('${_ai!['summary'] ?? ''}'.trim().isNotEmpty) Text('${_ai!['summary']}', style: const TextStyle(fontSize: 15, height: 1.4)),
                      if ('${_ai!['lead_rating'] ?? ''}'.trim().isNotEmpty || '${_ai!['closure_probability'] ?? ''}'.trim().isNotEmpty) ...[
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          children: [
                            if ('${_ai!['lead_rating'] ?? ''}'.trim().isNotEmpty) Pill('${_ai!['lead_rating']}', icon: Icons.local_fire_department_outlined),
                            if ('${_ai!['closure_probability'] ?? ''}'.trim().isNotEmpty) Pill('Chance to close: ${_ai!['closure_probability']}', tone: PillTone.blue),
                          ],
                        ),
                      ],
                      if ('${_ai!['suggestions'] ?? ''}'.trim().isNotEmpty) ...[
                        const SizedBox(height: 12),
                        const Text('Next steps', style: TextStyle(fontSize: 12.5, color: Brand.muted, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 4),
                        Text('${_ai!['suggestions']}', style: const TextStyle(fontSize: 15, height: 1.4)),
                      ],
                      if (_ai!['created_at'] != null) ...[
                        const SizedBox(height: 8),
                        Text('Written ${formatWhen('${_ai!['created_at']}')}', style: const TextStyle(fontSize: 12, color: Brand.faint)),
                      ],
                    ],
                  ),
          ),
        ],
      ),

      // The deal itself
      _InfoCard(
        title: 'About the deal',
        children: [
          _InfoRow(icon: Icons.work_outline, label: 'Deal', value: '${deal['title'] ?? 'Untitled deal'}'),
          _InfoRow(
            icon: Icons.sell_outlined,
            label: 'Category',
            value: deal['category_id'] == null ? (_categories.isEmpty ? 'No categories set up yet' : 'Not set') : categoryLabel(_categories, deal['category_id'], deal['subcategory_id']),
            valueStyle: deal['category_id'] == null ? const TextStyle(fontSize: 16, color: Brand.faint) : null,
            action: !write ? null : (_categories.isEmpty ? (boot.canManage ? 'Set up' : null) : (deal['category_id'] == null ? 'Choose' : 'Change')),
            onTap: write && (_categories.isNotEmpty || boot.canManage) ? () => _pickCategory(boot) : null,
          ),
          _InfoRow(
            icon: Icons.notes,
            label: 'Description',
            value: '${deal['description'] ?? ''}'.trim().isEmpty ? 'No description yet' : '${deal['description']}',
            valueStyle: '${deal['description'] ?? ''}'.trim().isEmpty ? const TextStyle(fontSize: 16, color: Brand.faint) : const TextStyle(fontSize: 15.5, height: 1.35),
            action: write ? ('${deal['description'] ?? ''}'.trim().isEmpty ? 'Add' : 'Edit') : null,
            onTap: write ? _editDescription : null,
          ),
          _InfoRow(
            icon: Icons.currency_rupee,
            label: 'Value',
            value: deal['value'] == null ? 'Not set yet' : dealMoney(deal['value']),
            valueStyle: deal['value'] == null ? const TextStyle(fontSize: 16, color: Brand.faint) : const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
          ),
          if (open)
            _InfoRow(
              icon: Icons.linear_scale,
              label: 'Stage',
              value: stageIndex >= 0 ? '$stageName  ·  step ${stageIndex + 1} of ${boot.stages.length}' : stageName,
              below: stageIndex >= 0 ? _StageBar(count: boot.stages.length, at: stageIndex) : null,
              action: write ? 'Move' : null,
              onTap: write ? () => _pickStage(boot, stageIndex) : null,
            )
          else
            _InfoRow(
              icon: status == 'won' ? Icons.emoji_events_outlined : Icons.flag_outlined,
              label: 'Result',
              value: closedLine,
              valueStyle: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: status == 'won' ? Brand.blue : Brand.text),
              note: '${deal['won_lost_reason'] ?? ''}'.isEmpty ? null : '${deal['won_lost_reason']}',
            ),
          _InfoRow(
            icon: Icons.event_outlined,
            label: 'Came in on',
            value: created == null ? '—' : formatDay(toIst(created)),
            note: deal['priority'] == 'high' && open ? 'Hot deal' : null,
          ),
        ],
      ),

      // Who works on it
      _InfoCard(
        title: 'Who has it',
        children: [
          _InfoRow(
            leading: owner == null ? null : Avatar(boot.who(owner), size: 36),
            icon: Icons.person_off_outlined,
            label: 'Deal is with',
            value: owner == null ? 'No one yet' : boot.who(owner),
            action: boot.canAssign ? (_busy == 'owner' ? 'Giving…' : 'Change') : null,
            onTap: boot.canAssign && !busy ? () => _give(boot) : null,
          ),
          if (_hasChatOwner)
            _InfoRow(
              icon: _chatChannel == 'instagram' ? Icons.camera_alt_outlined : Icons.forum_outlined,
              label: _chatChannel == 'instagram' ? 'Instagram chat is with' : 'WhatsApp chat is with',
              value: _chatOwner == null ? 'No one' : boot.who(_chatOwner),
              note: chatElsewhere ? 'Not the same person as the deal' : null,
              noteColor: Brand.red,
              action: chatElsewhere && boot.canAssign ? (_busy == 'chat' ? 'Giving…' : 'Give to ${firstName(boot.who(owner))}') : null,
              onTap: chatElsewhere && boot.canAssign && !busy ? () => _chatToOwner(boot) : null,
            ),
        ],
      ),

      // What to do next
      _InfoCard(
        title: 'What to do next',
        trailing: boot.canWrite ? TextButton.icon(onPressed: () => _addTask(boot), icon: const Icon(Icons.add, size: 18), label: const Text('Add task')) : null,
        children: [
          if (open)
            _InfoRow(
              icon: Icons.alarm,
              label: 'Next follow-up',
              valueWidget: FollowText(deal['next_follow_up_at'] as String?, empty: 'Not set', size: 16),
              action: write ? 'Change' : null,
              onTap: write ? () => _changeFollowUp(deal) : null,
            ),
          if (!_loaded && _error.isEmpty)
            const Padding(padding: EdgeInsets.all(16), child: LinearProgressIndicator())
          else if (_loaded && _tasks.isEmpty)
            const _InfoRow(icon: Icons.task_alt, label: 'Tasks', value: 'No tasks yet', valueStyle: TextStyle(fontSize: 15, color: Brand.faint))
          else
            for (final t in [...openTasks, ...doneTasks])
              _InfoRow(
                leading: IconButton(
                  tooltip: t['done_at'] == null ? 'Mark done' : 'Not done yet',
                  // Only a manager, the person it is for, or whoever made it (as the server)
                  onPressed: boot.canWrite && (boot.canAssign || '${t['assigned_to']}' == boot.me || '${t['created_by']}' == boot.me) ? () => _tick(t) : null,
                  icon: Icon(t['done_at'] == null ? Icons.radio_button_unchecked : Icons.check_circle, color: Brand.blue),
                ),
                icon: Icons.task_alt,
                label: t['done_at'] != null ? 'Task · done' : ('${t['assigned_to']}' == boot.me ? 'Task for you' : 'Task for ${firstName(boot.who(t['assigned_to']))}'),
                value: '${t['title']}',
                valueStyle: t['done_at'] != null ? const TextStyle(fontSize: 15, color: Brand.faint, decoration: TextDecoration.lineThrough) : null,
                below: t['done_at'] != null ? null : FollowText(t['due_at'] as String?, empty: 'No time'),
              ),
        ],
      ),

      // Products and quotes (made on the website)
      if (lines.isNotEmpty || quotes.isNotEmpty)
        _InfoCard(
          title: 'Products and quotes',
          children: [
            for (final l in lines)
              _InfoRow(
                icon: Icons.inventory_2_outlined,
                label: '${l['quantity']} × ${dealMoney(l['price'])}${(l['gst_rate'] as num? ?? 0) > 0 ? ' · GST ${l['gst_rate']}%' : ''}',
                value: '${l['name']}',
              ),
            if (lines.isNotEmpty)
              _InfoRow(icon: Icons.receipt_long_outlined, label: 'Total', value: dealMoney((_products?['totals'] as Map?)?['total']), valueStyle: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
            for (final q in quotes) _InfoRow(icon: Icons.description_outlined, label: 'Quote ${q['number']} · ${quoteState(q, DateTime.now())}', value: dealMoney(q['total'])),
          ],
        ),

      // Close the deal, like WhatsApp's actions at the bottom of a contact
      if (boot.canWrite)
        _InfoCard(
          children: open
              ? [
                  _ActionRow(icon: Icons.emoji_events_outlined, text: 'Mark as won', color: Brand.blue, onTap: busy ? null : () => _close('won')),
                  _ActionRow(icon: Icons.block, text: 'Mark as lost', color: Brand.red, onTap: busy ? null : () => _close('lost')),
                  _ActionRow(icon: Icons.pause_circle_outline, text: 'Put on hold', color: Brand.textSoft, onTap: busy ? null : () => _change({'status': 'on_hold'}, 'Put on hold.', key: 'status')),
                ]
              : [_ActionRow(icon: Icons.replay, text: 'Reopen this deal', color: Brand.blue, onTap: busy ? null : () => _change({'status': 'active'}, 'Deal reopened.', key: 'status'))],
        ),
    ];
  }
}

/// A white card on the grey page, with an optional green title.
class _InfoCard extends StatelessWidget {
  const _InfoCard({required this.children, this.title, this.trailing});
  final List<Widget> children;
  final String? title;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(bottom: 10),
    child: Material(
      color: Colors.white,
      child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (title != null)
          Padding(
            padding: EdgeInsets.fromLTRB(16, 12, trailing == null ? 16 : 4, trailing == null ? 4 : 0),
            child: Row(
              children: [
                Expanded(child: Text(title!, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: Brand.blue))),
                ?trailing,
              ],
            ),
          ),
        ...children,
      ],
    ),
    ),
  );
}

/// One fact: an icon, a small grey label saying what it is, the value (and a line under it), and what you can do.
class _InfoRow extends StatelessWidget {
  const _InfoRow({
    required this.icon,
    required this.label,
    this.value,
    this.valueWidget,
    this.valueStyle,
    this.note,
    this.noteColor = Brand.muted,
    this.below,
    this.leading,
    this.action,
    this.onTap,
  });
  final IconData icon;
  final String label;
  final String? value;
  final Widget? valueWidget;
  final TextStyle? valueStyle;
  final String? note;
  final Color noteColor;
  final Widget? below;
  final Widget? leading;
  final String? action;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => InkWell(
    onTap: onTap,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 12, 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          SizedBox(width: 40, child: Center(child: leading ?? Icon(icon, color: Brand.muted, size: 24))),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(fontSize: 12.5, color: Brand.muted)),
                const SizedBox(height: 2),
                valueWidget ?? Text(value ?? '', style: valueStyle ?? const TextStyle(fontSize: 16, color: Brand.text, fontWeight: FontWeight.w500)),
                if (note != null) ...[const SizedBox(height: 2), Text(note!, style: TextStyle(fontSize: 13, color: noteColor))],
                if (below != null) ...[const SizedBox(height: 6), below!],
              ],
            ),
          ),
          if (action != null) ...[
            const SizedBox(width: 8),
            Text(action!, style: TextStyle(fontWeight: FontWeight.w600, color: onTap == null ? Brand.faint : Brand.blue)),
          ],
        ],
      ),
    ),
  );
}

/// A thin bar of the stages: done in green, the rest grey.
class _StageBar extends StatelessWidget {
  const _StageBar({required this.count, required this.at});
  final int count;
  final int at;
  @override
  Widget build(BuildContext context) => Row(
    children: [
      for (var i = 0; i < count; i++)
        Expanded(
          child: Container(
            height: 5,
            margin: EdgeInsets.only(right: i == count - 1 ? 0 : 4),
            decoration: BoxDecoration(color: i <= at ? Brand.blue : Brand.line, borderRadius: BorderRadius.circular(3)),
          ),
        ),
    ],
  );
}

/// Won / lost / on hold at the bottom: a coloured icon and words, like WhatsApp's Block and Report rows.
class _ActionRow extends StatelessWidget {
  const _ActionRow({required this.icon, required this.text, required this.color, required this.onTap});
  final IconData icon;
  final String text;
  final Color color;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => ListTile(
    onTap: onTap,
    minTileHeight: 52,
    leading: SizedBox(width: 40, child: Icon(icon, color: color)),
    title: Text(text, style: TextStyle(fontSize: 16, color: color, fontWeight: FontWeight.w600)),
  );
}

/// "Today", "Yesterday", "To do": a small chip in the middle, like WhatsApp's day chips.
class _DayChip extends StatelessWidget {
  const _DayChip(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Center(
    child: Container(
      margin: const EdgeInsets.symmetric(vertical: 8),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(8), boxShadow: const [BoxShadow(color: Color(0x14000000), blurRadius: 1, offset: Offset(0, 1))]),
      child: Text(text, style: const TextStyle(fontSize: 12.5, color: Brand.textSoft, fontWeight: FontWeight.w500)),
    ),
  );
}

/// Something the app did (moved, given, follow-up set, created): a small grey line in the middle.
class _EventLine extends StatelessWidget {
  const _EventLine({required this.event, required this.icon});
  final Map<String, dynamic> event;
  final IconData icon;
  @override
  Widget build(BuildContext context) {
    final by = '${event['by'] ?? ''}'.trim();
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 3, horizontal: 24),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(color: const Color(0xFFFFF5C4), borderRadius: BorderRadius.circular(8)),
        child: Text.rich(
          TextSpan(children: [
            WidgetSpan(alignment: PlaceholderAlignment.middle, child: Padding(padding: const EdgeInsets.only(right: 6), child: Icon(icon, size: 14, color: Brand.textSoft))),
            TextSpan(text: '${event['content'] ?? ''}'),
            TextSpan(text: '  ${[if (by.isNotEmpty) firstName(by), formatTime('${event['created_at']}')].join(' · ')}', style: const TextStyle(fontSize: 11, color: Brand.muted)),
          ]),
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 13, color: Brand.text, height: 1.3),
        ),
      ),
    );
  }
}

/// A note, call, WhatsApp or meeting your team wrote: a message bubble on the right, with who and when.
class _EventBubble extends StatelessWidget {
  const _EventBubble({required this.event, required this.icon, required this.label});
  final Map<String, dynamic> event;
  final IconData icon;
  final String label;
  @override
  Widget build(BuildContext context) {
    final by = '${event['by'] ?? ''}'.trim();
    return Align(
      alignment: Alignment.centerRight,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.82),
        child: Container(
          margin: const EdgeInsets.only(top: 3, bottom: 3, left: 40),
          padding: const EdgeInsets.fromLTRB(10, 6, 10, 6),
          decoration: BoxDecoration(
            color: Brand.bubble,
            borderRadius: BorderRadius.circular(10),
            boxShadow: const [BoxShadow(color: Color(0x14000000), blurRadius: 1, offset: Offset(0, 1))],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 14, color: Brand.blue),
                  const SizedBox(width: 4),
                  Flexible(child: Text(by.isEmpty ? label : '$label · ${firstName(by)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: Brand.blue))),
                ],
              ),
              const SizedBox(height: 2),
              Text('${event['content'] ?? ''}', style: const TextStyle(fontSize: 15, color: Brand.text, height: 1.3)),
              Align(
                alignment: Alignment.centerRight,
                child: Text(formatTime('${event['created_at']}'), style: const TextStyle(fontSize: 11, color: Brand.muted)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// An open task at the bottom of the chat, with a tick.
class _TaskCard extends StatelessWidget {
  const _TaskCard({required this.task, required this.who, required this.onTick});
  final Map<String, dynamic> task;
  final String? who;
  final VoidCallback? onTick;
  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.symmetric(vertical: 3),
    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(10)),
    child: Row(
      children: [
        IconButton(tooltip: 'Mark done', onPressed: onTick, icon: const Icon(Icons.radio_button_unchecked, color: Brand.blue)),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${task['title']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500)),
                Row(children: [Flexible(child: FollowText(task['due_at'] as String?, empty: 'No time')), if (who != null) ...[const SizedBox(width: 10), OwnerTag(who!)]]),
              ],
            ),
          ),
        ),
        const SizedBox(width: 8),
      ],
    ),
  );
}

/// Write what the deal is about (its own text box, freed with the dialog).
class _DescriptionDialog extends StatefulWidget {
  const _DescriptionDialog({required this.initial});
  final String initial;
  @override
  State<_DescriptionDialog> createState() => _DescriptionDialogState();
}

class _DescriptionDialogState extends State<_DescriptionDialog> {
  late final _text = TextEditingController(text: widget.initial);
  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Description'),
    content: TextField(
      controller: _text,
      autofocus: true,
      minLines: 3,
      maxLines: 8,
      maxLength: 2000,
      textCapitalization: TextCapitalization.sentences,
      decoration: const InputDecoration(hintText: 'What the customer wants, like: 3 sittings before the wedding on 18 Dec'),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Back')),
      FilledButton(onPressed: () => Navigator.pop(context, _text.text.trim()), child: const Text('Save')),
    ],
  );
}
