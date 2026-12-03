import 'package:flutter/material.dart';

import '../../data/app_state.dart';
import '../../data/pipeline_logic.dart';
import '../../data/team_logic.dart' show firstName;
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import '../more/team_members_screen.dart';
import 'deal_screen.dart';
import 'new_deal_screen.dart';
import 'pipeline_parts.dart';
import 'deal_categories_screen.dart';

/// The Sales Pipeline in the app. Simple on purpose (owner, 30 Nov 2026: "its heavy need simple and unique design";
/// before that: "team members chat assigning"): the open value in one line, the team as a row of faces (tap one to
/// see their deals), WhatsApp-style tabs, and plain rows.
/// Board (by stage), List (search, pick several to give or share out), Follow-ups (what is due, done in a tap) and
/// Team (who has what, deals nobody has, share them out evenly). Deals given to someone take the customer's chat along.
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
  String? _teamError;
  String? _listError;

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
      // Follow-ups due on deals older than the newest 500 (a business with many deals still sees every one due)
      app.load('pipeline_due', '/api/pipeline/leads', query: const {'status': 'active', 'follow': 'due', 'limit': '500'}, force: true),
      app.load('pipeline_tasks', '/api/pipeline/tasks', query: const {'status': 'open'}, force: true),
    ]);
    if (!mounted || !views) return;
    if (_view == 1) _loadList();
    if (_view == 3) _loadTeam();
  }

  List<Map<String, dynamic>> _deals(AppState app) => mergeDeals(app.cached('pipeline_deals')?['leads'] as List?, app.cached('pipeline_due')?['leads'] as List?);
  List<Map<String, dynamic>> _tasks(AppState app) => [for (final t in (app.cached('pipeline_tasks')?['tasks'] as List? ?? const [])) Map<String, dynamic>.from(t as Map)];

  /// Open deals each person has now (for "Has 3" in the pickers).
  Map<String, int> _load(AppState app) {
    final counts = <String, int>{};
    for (final d in _deals(app)) {
      final id = '${d['assigned_to'] ?? ''}';
      if (id.isNotEmpty) counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  }

  Future<void> _loadList({bool more = false}) async {
    final app = AppScope.read(context);
    final ask = ++_listAsk;
    setState(() {
      _listLoading = true;
      _listError = null;
    });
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
      // Shown in place of the list with Try again (a spinner that never stops looked broken)
      if (mounted && ask == _listAsk) setState(() => _listError = '$e');
    } finally {
      if (mounted && ask == _listAsk) setState(() => _listLoading = false);
    }
  }

  Future<void> _loadTeam() async {
    final app = AppScope.read(context);
    setState(() => _teamError = null);
    try {
      final data = await app.backend.get('/api/pipeline/team', {'organizationId': app.orgId});
      if (mounted) setState(() => _team = data);
    } catch (e) {
      if (mounted) setState(() => _teamError = '$e');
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

  void _pickOwner(String id) {
    setState(() => _owner = id);
    if (_view == 1) _loadList();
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

  /// Send deals to people: {person id (or '' for nobody) → deal ids}, 200 at a time. Returns (deals moved, chats moved,
  /// what was refused). One person refused (say, set to "only look" meanwhile) never stops the others' deals.
  Future<(int, int, String?)> _assign(Map<String, List<String>> plan, bool withChat) async {
    final app = AppScope.read(context);
    var moved = 0, chats = 0;
    String? refused;
    for (final entry in plan.entries) {
      for (var i = 0; i < entry.value.length; i += 200) {
        final ids = entry.value.sublist(i, (i + 200).clamp(0, entry.value.length));
        try {
          final data = await app.ask('/api/pipeline/leads/assign', {'ids': ids, 'assignedTo': entry.key.isEmpty ? null : entry.key, 'withChat': withChat});
          moved += (data['moved'] as num?)?.toInt() ?? 0;
          chats += (data['chats'] as num?)?.toInt() ?? 0;
        } catch (e) {
          refused ??= '$e'.replaceFirst('Exception: ', '');
        }
      }
    }
    return (moved, chats, refused);
  }

  String _chatsWord(int n) => n == 0 ? '' : ', with ${n == 1 ? 'the chat' : '$n chats'}';

  /// Give deals to one person (with their chats when asked).
  Future<void> _give(List<String> ids, {String title = 'Give to', Set<String> leaveOut = const {}}) async {
    if (ids.isEmpty) return toast(context, 'No deals to give.');
    final app = AppScope.read(context);
    final boot = PipelineBoot.of(app);
    final choice = await pickPerson(context, boot: boot, title: title, current: '', leaveOut: leaveOut, openDeals: _load(app));
    if (choice == null || !mounted) return;
    final (moved, chats, refused) = await _assign({choice.to ?? '': ids}, choice.withChat);
    if (!mounted) return;
    final name = choice.to == null ? 'no one' : firstName(boot.who(choice.to));
    toast(
      context,
      refused != null
          ? (moved == 0 ? refused : '${dealsLabelShort(moved)} given to $name. Not all: $refused')
          : moved == 0 && chats == 0
          ? 'Nothing changed: they were already with $name.'
          : '${dealsLabelShort(moved)} given to $name${_chatsWord(chats)}.',
    );
    setState(() => _picked = null);
    await _refresh();
  }

  /// Share deals between the people ticked: whoever has the fewest gets the next one.
  Future<void> _share(List<String> ids, {String? title, Set<String> leaveOut = const {}}) async {
    if (ids.isEmpty) return toast(context, 'No deals to share.');
    final app = AppScope.read(context);
    final boot = PipelineBoot.of(app);
    final result = await pickShare(context, boot: boot, ids: ids, load: _load(app), title: title, leaveOut: leaveOut);
    if (result == null || !mounted) return;
    final (moved, chats, refused) = await _assign(result.plan, result.withChat);
    if (!mounted) return;
    final names = [for (final id in result.plan.keys) firstName(boot.who(id))];
    final who = names.length == 1 ? names.first : '${names.take(names.length - 1).join(', ')} and ${names.last}';
    toast(context, refused != null ? '${dealsLabelShort(moved)} shared. Not all: $refused' : '${dealsLabelShort(moved)} shared: $who${_chatsWord(chats)}.');
    setState(() => _picked = null);
    await _refresh();
  }

  /// Press and hold a deal.
  Future<void> _actions(Map<String, dynamic> deal, PipelineBoot boot) async {
    final what = await dealActions(context, boot: boot, deal: deal, canPick: boot.canAssign && _view == 1);
    if (what == null || !mounted) return;
    final app = AppScope.read(context);
    switch (what) {
      case 'give':
        await _give(['${deal['id']}'], title: 'Give ${dealCustomer(deal)} to');
      case 'move':
        final to = await pickStage(context, boot, deal['pipeline_stage_id']);
        if (to == null || to == deal['pipeline_stage_id'] || !mounted) return;
        try {
          await app.ask('/api/pipeline/leads/${deal['id']}', {'pipeline_stage_id': to}, method: 'PATCH');
          if (mounted) toast(context, 'Moved to ${boot.stageName(to)}.');
          await _refresh();
        } catch (e) {
          if (mounted) toast(context, '$e');
        }
      case 'chat':
        await openCustomerChat(context, app, deal, null);
      case 'call':
        await callCustomer(context, dealPhone(deal));
      case 'pick':
        setState(() => _picked = {'${deal['id']}'});
    }
  }

  // ── Follow-ups: done (with the next one) or moved ──

  /// Deals whose Done is being saved: a second tap on a slow network does not save a second note and follow-up.
  final Set<String> _doneBusy = {};

  Future<void> _done(Map<String, dynamic> deal) async {
    final id = '${deal['id']}';
    if (_doneBusy.contains(id)) return;
    _doneBusy.add(id);
    try {
      await _doneOnce(deal);
    } finally {
      _doneBusy.remove(id);
    }
  }

  Future<void> _doneOnce(Map<String, dynamic> deal) async {
    final note = TextEditingController();
    var next = '3days';
    final go = await showModalBottomSheet<String>(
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
                Text('Followed up with ${dealCustomer(deal)}?', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                const SizedBox(height: 12),
                TextField(controller: note, maxLength: 500, minLines: 1, maxLines: 3, decoration: const InputDecoration(labelText: 'What happened? (not a must)')),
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
                FilledButton(onPressed: () => Navigator.pop(sheet, 'save'), child: const Text('Done')),
                TextButton(onPressed: () => Navigator.pop(sheet, 'move'), child: const Text('Not yet, move it to later')),
              ],
            ),
          ),
        ),
      ),
    );
    final text = note.text.trim();
    // (Not freed here: the dialog still draws this text box while it slides away; it goes with the dialog.)
    if (go == 'move' && mounted) return _snooze(deal);
    if (go != 'save' || !mounted) return;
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
    // Late = deals and tasks whose time has passed (the "due" count has both)
    final overdue =
        deals.where((d) => followUpState(d['next_follow_up_at'] as String?, now) == 'overdue').length +
        myTasks.where((t) => t['done_at'] == null && followUpState(t['due_at'] as String?, now) == 'overdue').length;
    final today = (due - overdue).clamp(0, due);
    final openValue = deals.fold<num>(0, (sum, d) => sum + dealValue(d));
    final loading = app.isLoading('pipeline_deals');
    final picking = _picked != null;

    // Android back while picking deals stops picking (the picked deals are not lost by leaving the screen)
    return PopScope(
      canPop: !picking,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && picking) setState(() => _picked = null);
      },
      child: Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        automaticallyImplyLeading: !widget.asTab && !picking,
        title: Text(picking ? '${_picked!.length} picked' : 'Deals'),
        leading: picking ? IconButton(onPressed: () => setState(() => _picked = null), icon: const Icon(Icons.close), tooltip: 'Stop picking') : null,
        actions: [
          if (picking && boot.canAssign) ...[
            IconButton(tooltip: 'Give to one person', onPressed: _picked!.isEmpty ? null : () => _give(_picked!.toList()), icon: const Icon(Icons.person_add_alt)),
            IconButton(tooltip: 'Share between people', onPressed: _picked!.isEmpty ? null : () => _share(_picked!.toList()), icon: const Icon(Icons.call_split)),
          ],
          if (!picking && boot.canAssign && _view == 1)
            IconButton(tooltip: 'Pick several', onPressed: () => setState(() => _picked = <String>{}), icon: const Icon(Icons.checklist)),
          if (!picking && boot.canManage)
            IconButton(
              tooltip: 'Deal categories',
              icon: const Icon(Icons.sell_outlined),
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const DealCategoriesScreen())),
            ),
          if (!picking) IconButton(onPressed: _refresh, icon: const Icon(Icons.refresh), tooltip: 'Bring up to date'),
        ],
      ),
      floatingActionButton: boot.canWrite && !picking
          ? FloatingActionButton(onPressed: _newDeal, tooltip: 'New deal', child: const Icon(Icons.add))
          : null,
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: CustomScrollView(
          slivers: [
            // The open value in one line, what is due under it
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 6),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(text: dealMoney(openValue, short: true), style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w700, color: Brand.text)),
                          TextSpan(text: '  open in ${deals.length == 1 ? '1 deal' : '${deals.length} deals'}', style: const TextStyle(fontSize: 14.5, color: Brand.muted)),
                        ],
                      ),
                    ),
                    const SizedBox(height: 2),
                    InkWell(
                      onTap: () => _go(2),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 2),
                        child: Text.rich(
                          TextSpan(
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                            children: [
                              if (overdue > 0) TextSpan(text: '$overdue late', style: const TextStyle(color: Brand.red)),
                              if (overdue > 0 && today > 0) const TextSpan(text: '  ·  ', style: TextStyle(color: Brand.faint)),
                              if (today > 0) TextSpan(text: '$today due today', style: const TextStyle(color: Brand.blue)),
                              if (due == 0) const TextSpan(text: 'Nothing due today', style: TextStyle(color: Brand.muted, fontWeight: FontWeight.w500)),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (boot.seeAll && _view != 3) SliverToBoxAdapter(child: PeopleStrip(boot: boot, deals: all, selected: _owner, onSelect: _pickOwner)),
            SliverPersistentHeader(
              pinned: true,
              delegate: TabsHeader(labels: const ['Board', 'List', 'Follow-ups', 'Team'], picked: _view, onPick: _go, badges: {2: due}),
            ),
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
    ),
    );
  }

  // ── Board: the stages as words, the picked stage's deals ──

  List<Widget> _boardView(PipelineBoot boot, List<Map<String, dynamic>> deals) {
    if (boot.stages.isEmpty) {
      return [const SliverToBoxAdapter(child: EmptyState(icon: Icons.linear_scale, title: 'No stages yet', text: 'Set your deal stages on the website: Sales Pipeline → Stages.'))];
    }
    final stage = boot.stages.any((s) => s['id'] == _stage) ? _stage! : '${boot.stages.first['id']}';
    final list = dealsInStage(deals, stage);
    final value = list.fold<num>(0, (sum, d) => sum + dealValue(d));
    return [
      SliverToBoxAdapter(
        child: WordTabs<String>(
          items: [for (final s in boot.stages) ('${s['id']}', '${s['name']}  ${deals.where((d) => d['pipeline_stage_id'] == s['id']).length}')],
          picked: stage,
          onPick: (id) => setState(() => _stage = id),
        ),
      ),
      SliverToBoxAdapter(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 2),
          child: Row(
            children: [
              StageMeter(count: boot.stages.length, at: boot.stageIndex(stage), width: 44),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  list.isEmpty ? 'Empty' : '${list.length == 1 ? '1 deal' : '${list.length} deals'} · ${dealMoney(value, short: true)}${boot.canWrite ? ' · hold one to move it' : ''}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13, color: Brand.muted),
                ),
              ),
            ],
          ),
        ),
      ),
      if (list.isEmpty)
        SliverToBoxAdapter(child: EmptyState(icon: Icons.inbox_outlined, title: 'No deals in ${boot.stageName(stage)}', text: _owner.isEmpty ? 'Deals moved here show up in this list.' : 'Nothing here for this person.'))
      else
        SliverList.builder(
          itemCount: list.length,
          itemBuilder: (_, i) => DealRow(deal: list[i], boot: boot, onTap: () => _open(list[i]), onLongPress: () => _actions(list[i], boot)),
        ),
    ];
  }

  // ── List: search, open / won / lost, pick several to give or share out ──

  List<Widget> _listView(PipelineBoot boot) {
    final list = _list;
    return [
      SliverToBoxAdapter(child: SearchField(hint: 'Search deal, customer or number', padding: const EdgeInsets.fromLTRB(16, 10, 16, 0), onChanged: (v) {
        _query = v;
        _loadList();
      })),
      SliverToBoxAdapter(
        child: WordTabs<String>(
          items: const [('active', 'Open'), ('won', 'Won'), ('lost', 'Lost'), ('on_hold', 'On hold'), ('all', 'All')],
          picked: _status,
          onPick: (id) {
            setState(() => _status = id);
            _loadList();
          },
        ),
      ),
      if (list == null && _listError != null)
        SliverToBoxAdapter(child: _LoadProblem(text: _listError!, onRetry: _loadList))
      else if (list == null)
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
              onLongPress: _picked != null ? null : () => _actions(d, boot),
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
          SliverToBoxAdapter(child: GreenLabel('${titles[key]} · ${groups[key]!.length}', red: key == 'overdue')),
          SliverList.builder(
            itemCount: groups[key]!.length,
            itemBuilder: (context, i) {
              final (kind, item) = groups[key]![i];
              if (kind == 'deal') {
                return DealRow(
                  deal: item,
                  boot: boot,
                  onTap: () => _open(item),
                  onLongPress: () => _actions(item, boot),
                  trailing: boot.canWrite
                      ? IconButton(tooltip: 'Done', icon: const Icon(Icons.check_circle_outline, color: Brand.blue, size: 26), onPressed: () => _done(item))
                      : null,
                );
              }
              // Only a manager, the person it is for, or whoever made it may tick a task (as the server)
              final mayTick = boot.canWrite && (boot.canAssign || '${item['assigned_to']}' == boot.me || '${item['created_by']}' == boot.me);
              return _TaskRow(task: item, boot: boot, onTick: mayTick ? () => _tick(item) : null, onOpen: (deal) => _open(deal));
            },
          ),
        ],
    ];
  }

  // ── Team: who has what, deals nobody has, share them out ──

  List<Widget> _teamView(PipelineBoot boot, List<Map<String, dynamic>> deals) {
    final team = _team;
    if (team == null && _teamError != null) {
      return [SliverToBoxAdapter(child: _LoadProblem(text: _teamError!, onRetry: _loadTeam))];
    }
    if (team == null) {
      return [const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())))];
    }
    final app = AppScope.read(context);
    final people = [for (final p in (team['people'] as List? ?? const [])) Map<String, dynamic>.from(p as Map)];
    final none = team['none'] is Map ? Map<String, dynamic>.from(team['none'] as Map) : null;
    final noOwnerIds = [for (final d in deals.where((d) => d['assigned_to'] == null)) '${d['id']}'];
    int n(Map p, String key) => (p[key] as num?)?.toInt() ?? 0;
    final most = people.fold<int>(1, (m, p) => n(p, 'open') > m ? n(p, 'open') : m);
    final manageTeam = app.can('team') || app.can('assign');

    return [
      if (none != null && n(none, 'open') > 0) ...[
        const SliverToBoxAdapter(child: GreenLabel('Waiting for someone')),
        SliverToBoxAdapter(
          child: InkWell(
            onTap: () => _go(1, owner: 'none'),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 10),
              child: Row(
                children: [
                  Container(
                    width: 46,
                    height: 46,
                    decoration: const BoxDecoration(color: Brand.page, shape: BoxShape.circle),
                    child: const Icon(Icons.person_off_outlined, color: Brand.muted),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${dealsLabelShort(n(none, 'open'))} with no one', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                        Text(
                          '${dealMoney(none['openValue'], short: true)}${n(none, 'chats') > 0 ? ' · ${n(none, 'chats')} chat${n(none, 'chats') == 1 ? '' : 's'} too' : ''}',
                          style: const TextStyle(fontSize: 13.5, color: Brand.muted),
                        ),
                      ],
                    ),
                  ),
                  if (boot.canAssign && noOwnerIds.isNotEmpty) FilledButton(onPressed: () => _share(noOwnerIds, title: 'Share ${dealsLabelShort(noOwnerIds.length)} with no one'), child: const Text('Share')),
                ],
              ),
            ),
          ),
        ),
      ],
      SliverToBoxAdapter(child: GreenLabel(boot.seeAll ? 'Who has what' : 'Your work')),
      SliverList.builder(
        itemCount: people.length,
        itemBuilder: (context, i) => _PersonRow(
          person: people[i],
          me: boot.me,
          most: most,
          onTap: () => _personSheet(boot, people[i], deals),
        ),
      ),
      if (!boot.seeAll)
        const SliverToBoxAdapter(
          child: Padding(
            padding: EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: Text('You see your own work. A manager sees the whole team and gives out deals and chats.', style: TextStyle(color: Brand.muted)),
          ),
        ),
      if (manageTeam)
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.only(top: 8),
            child: ListTile(
              leading: const Icon(Icons.manage_accounts_outlined, color: Brand.blue),
              title: const Text('Team members', style: TextStyle(fontWeight: FontWeight.w600)),
              subtitle: const Text('Add people, roles, and who gets new chats and deals in turn'),
              trailing: const Icon(Icons.chevron_right, color: Brand.faint),
              onTap: () async {
                await Navigator.push(context, MaterialPageRoute(builder: (_) => const TeamMembersScreen()));
                if (mounted) _refresh();
              },
            ),
          ),
        ),
    ];
  }

  /// One person: their numbers in words, and what a manager can do with their deals.
  Future<void> _personSheet(PipelineBoot boot, Map<String, dynamic> p, List<Map<String, dynamic>> deals) async {
    final id = '${p['id']}';
    var theirs = [for (final d in deals.where((d) => '${d['assigned_to']}' == id)) '${d['id']}'];
    int n(String key) => (p[key] as num?)?.toInt() ?? 0;
    // The board holds the newest 500 open deals: the team numbers count all of them
    final count = n('open') > theirs.length ? n('open') : theirs.length;
    final name = id == boot.me ? '${p['name']} (you)' : '${p['name']}';
    final what = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            ListTile(
              leading: Avatar('${p['name']}', size: 48),
              title: Text(name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              subtitle: Text('${dealsLabelShort(n('open'))} open · ${dealMoney(p['openValue'])}'),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              child: Wrap(
                spacing: 20,
                runSpacing: 10,
                children: [
                  _Fact('Late', '${n('overdue')}', red: n('overdue') > 0),
                  _Fact('Due today', '${n('dueToday')}'),
                  _Fact('Tasks due', '${n('tasksDue')}'),
                  _Fact('Won this month', n('wonCount') > 0 ? dealMoney(p['wonValue'], short: true) : '0'),
                  _Fact('Chats', n('unreadChats') > 0 ? '${n('chats')} (${n('unreadChats')} new)' : '${n('chats')}'),
                ],
              ),
            ),
            const Divider(height: 1),
            ListTile(leading: const Icon(Icons.list), title: const Text('See their deals'), onTap: () => Navigator.pop(sheet, 'see')),
            if (boot.canAssign && count > 0) ...[
              ListTile(leading: const Icon(Icons.person_add_alt), title: Text('Give all $count to someone'), subtitle: const Text('When they are on leave or have left'), onTap: () => Navigator.pop(sheet, 'give')),
              if (count > 1) ListTile(leading: const Icon(Icons.call_split), title: Text('Share their $count deals'), subtitle: const Text('Evenly between the people you tick'), onTap: () => Navigator.pop(sheet, 'share')),
            ],
          ],
        ),
      ),
    );
    if (!mounted) return;
    if ((what == 'give' || what == 'share') && count > theirs.length) {
      final all = await _openDealsOf(id);
      if (!mounted) return;
      if (all == null) {
        toast(context, 'Could not load all of their deals. Check the internet and try again.');
        return;
      }
      theirs = all;
    }
    switch (what) {
      case 'see':
        _go(1, owner: id == boot.me ? 'me' : id);
      case 'give':
        await _give(theirs, title: 'Give ${firstName('${p['name']}')}\'s ${theirs.length} deals to', leaveOut: {id});
      case 'share':
        await _share(theirs, title: 'Share ${firstName('${p['name']}')}\'s ${theirs.length} deals', leaveOut: {id});
    }
  }

  /// Every open deal one person has, from the server (500 at a time, up to 5,000); null when it could not be read.
  Future<List<String>?> _openDealsOf(String ownerId) async {
    final app = AppScope.read(context);
    final ids = <String>[];
    try {
      for (var page = 0; page < 10; page++) {
        final data = await app.backend.get('/api/pipeline/leads', {'organizationId': app.orgId, 'status': 'active', 'owner': ownerId, 'limit': '500', 'offset': '${ids.length}'});
        final rows = data['leads'] as List? ?? const [];
        ids.addAll([for (final d in rows) '${(d as Map)['id']}']);
        if (data['hasMore'] != true || rows.isEmpty) break;
      }
      return ids;
    } catch (_) {
      return null;
    }
  }
}

String dealsLabelShort(int n) => n == 1 ? '1 deal' : '$n deals';

/// A task in Follow-ups: a round tick, the task, when, who and for which customer.
class _TaskRow extends StatelessWidget {
  const _TaskRow({required this.task, required this.boot, required this.onTick, required this.onOpen});
  final Map<String, dynamic> task;
  final PipelineBoot boot;
  final VoidCallback? onTick;
  final ValueChanged<Map<String, dynamic>> onOpen;
  @override
  Widget build(BuildContext context) {
    final deal = task['deal'] is Map ? Map<String, dynamic>.from(task['deal'] as Map) : null;
    final kindLabel = taskKinds.firstWhere((k) => k.$1 == task['kind'], orElse: () => ('todo', 'To do')).$2;
    return InkWell(
      onTap: deal == null ? null : () => onOpen({...deal, 'id': task['lead_id']}),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 4, 8, 0),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 46,
              child: IconButton(tooltip: 'Mark done', onPressed: onTick, icon: const Icon(Icons.radio_button_unchecked, color: Brand.blue, size: 28)),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Container(
                padding: const EdgeInsets.only(top: 8, bottom: 10, right: 8),
                decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Brand.line))),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${task['title']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w500)),
                    const SizedBox(height: 3),
                    Text(
                      [kindLabel, if (deal != null) dealCustomer(deal)].join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13, color: Brand.muted),
                    ),
                    const SizedBox(height: 3),
                    Row(
                      children: [
                        Flexible(child: FollowText(task['due_at'] as String?)),
                        if (boot.seeAll) ...[const SizedBox(width: 10), OwnerTag(boot.who(task['assigned_to']))],
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A person in the Team tab: open deals, a thin bar for how much they carry next to the busiest, what is late.
class _PersonRow extends StatelessWidget {
  const _PersonRow({required this.person, required this.me, required this.most, required this.onTap});
  final Map<String, dynamic> person;
  final String me;
  final int most;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    int n(String key) => (person[key] as num?)?.toInt() ?? 0;
    final name = person['id'] == me ? '${person['name']} (you)' : '${person['name']}';
    final open = n('open');
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Avatar('${person['name']}', size: 46),
            const SizedBox(width: 14),
            Expanded(
              child: Container(
                padding: const EdgeInsets.only(bottom: 12),
                decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Brand.line))),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
                        Text(open == 1 ? '1 open' : '$open open', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Brand.textSoft)),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text.rich(
                      TextSpan(
                        style: const TextStyle(fontSize: 13.5, color: Brand.muted),
                        children: [
                          TextSpan(text: dealMoney(person['openValue'], short: true)),
                          if (n('overdue') > 0) TextSpan(text: '  ·  ${n('overdue')} late', style: const TextStyle(color: Brand.red, fontWeight: FontWeight.w600)),
                          if (n('dueToday') > 0) TextSpan(text: '  ·  ${n('dueToday')} today', style: const TextStyle(color: Brand.blue, fontWeight: FontWeight.w600)),
                          if (n('tasksDue') > 0) TextSpan(text: '  ·  ${n('tasksDue')} task${n('tasksDue') == 1 ? '' : 's'}'),
                          TextSpan(text: '  ·  ${n('chats')} chat${n('chats') == 1 ? '' : 's'}'),
                          if (n('unreadChats') > 0) TextSpan(text: ' (${n('unreadChats')} new)', style: const TextStyle(color: Brand.blue)),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(3),
                            child: LinearProgressIndicator(value: most == 0 ? 0 : open / most, minHeight: 5, backgroundColor: Brand.line, color: Brand.blue),
                          ),
                        ),
                        if (n('wonCount') > 0) ...[
                          const SizedBox(width: 10),
                          Text('Won ${dealMoney(person['wonValue'], short: true)}', style: const TextStyle(fontSize: 12.5, color: Brand.blue, fontWeight: FontWeight.w600)),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact(this.label, this.value, {this.red = false});
  final String label;
  final String value;
  final bool red;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    mainAxisSize: MainAxisSize.min,
    children: [
      Text(value, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: red ? Brand.red : Brand.text)),
      Text(label, style: const TextStyle(fontSize: 12.5, color: Brand.muted)),
    ],
  );
}

/// A list that could not load: what went wrong, in plain words, and Try again (instead of a spinner that never stops).
class _LoadProblem extends StatelessWidget {
  const _LoadProblem({required this.text, required this.onRetry});
  final String text;
  final VoidCallback onRetry;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(24, 40, 24, 24),
    child: Column(
      children: [
        const Icon(Icons.cloud_off_outlined, size: 40, color: Brand.muted),
        const SizedBox(height: 12),
        Text(text, textAlign: TextAlign.center, style: const TextStyle(color: Brand.textSoft, height: 1.35)),
        const SizedBox(height: 14),
        OutlinedButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh), label: const Text('Try again')),
      ],
    ),
  );
}
