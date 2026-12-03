import 'package:flutter/material.dart';

import '../../data/app_state.dart';
import '../../data/pipeline_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';

/// Deal categories and sub-categories (owner, 3 Dec 2026: "every deal ki category and sub categories vundali, evi settings
/// nunchi setup cheskovali, so manchi analytics ki"): the same list as the website's Sales Pipeline → Stages → Deal
/// categories (`PUT /api/pipeline/settings {categories}`). Renaming keeps the deals in it (the ids stay); new ones get
/// their ids from the server.
class DealCategoriesScreen extends StatefulWidget {
  const DealCategoriesScreen({super.key});
  @override
  State<DealCategoriesScreen> createState() => _DealCategoriesScreenState();
}

class _DealCategoriesScreenState extends State<DealCategoriesScreen> {
  List<Map<String, dynamic>>? _saved;
  List<Map<String, dynamic>> _draft = [];
  String _error = '';
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    try {
      final data = await app.backend.get('/api/pipeline/settings', {'organizationId': app.orgId});
      if (!mounted) return;
      final list = readCategories((data['settings'] as Map?)?['categories']);
      setState(() {
        _saved = list;
        _draft = _copy(list);
        _error = '';
      });
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  static List<Map<String, dynamic>> _copy(List<Map<String, dynamic>> list) => [
    for (final c in list) {'id': c['id'], 'name': c['name'], 'subs': [for (final s in c['subs'] as List) Map<String, dynamic>.from(s as Map)]},
  ];

  bool get _changed => _saved != null && _same(_saved!, _draft) == false;
  static bool _same(List<Map<String, dynamic>> a, List<Map<String, dynamic>> b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i]['id'] != b[i]['id'] || a[i]['name'] != b[i]['name']) return false;
      final sa = a[i]['subs'] as List, sb = b[i]['subs'] as List;
      if (sa.length != sb.length) return false;
      for (var j = 0; j < sa.length; j++) {
        if ((sa[j] as Map)['id'] != (sb[j] as Map)['id'] || (sa[j] as Map)['name'] != (sb[j] as Map)['name']) return false;
      }
    }
    return true;
  }

  /// A name from a small dialog (new or renamed); null when closed.
  Future<String?> _askName(String title, {String initial = '', String hint = ''}) =>
      showDialog<String>(context: context, builder: (_) => _NameDialog(title: title, initial: initial, hint: hint));

  bool _taken(String name, List list, [Object? except]) => list.any((x) => (x as Map)['id'] != except && '${x['name']}'.toLowerCase() == name.toLowerCase());

  Future<void> _addCategory() async {
    final name = await _askName('New category', hint: 'Like: Bridal');
    if (name == null || name.isEmpty || !mounted) return;
    if (_taken(name, _draft)) return toast(context, '$name is already in the list.');
    setState(() => _draft.add({'id': null, 'name': name, 'subs': <Map<String, dynamic>>[]}));
  }

  Future<void> _addSub(Map<String, dynamic> cat) async {
    final name = await _askName('New sub-category under ${cat['name']}', hint: 'Like: Makeup');
    if (name == null || name.isEmpty || !mounted) return;
    final subs = cat['subs'] as List;
    if (_taken(name, subs)) return toast(context, '$name is already under ${cat['name']}.');
    setState(() => subs.add({'id': null, 'name': name}));
  }

  Future<void> _rename(Map item, List list, String what) async {
    final name = await _askName('Rename $what', initial: '${item['name']}');
    if (name == null || name.isEmpty || !mounted) return;
    if (_taken(name, list, item['id'])) return toast(context, '$name is already in the list.');
    setState(() => item['name'] = name);
  }

  Future<void> _save() async {
    final app = AppScope.read(context);
    setState(() => _saving = true);
    try {
      // New ones go without an id, so the server makes real ones
      final body = [
        for (final c in _draft)
          {
            if (c['id'] != null) 'id': c['id'],
            'name': c['name'],
            'subs': [for (final s in c['subs'] as List) {if ((s as Map)['id'] != null) 'id': s['id'], 'name': s['name']}],
          },
      ];
      final data = await app.ask('/api/pipeline/settings', {'categories': body}, method: 'PUT');
      if (!mounted) return;
      final list = readCategories((data['settings'] as Map?)?['categories']);
      setState(() {
        _saved = list;
        _draft = _copy(list);
      });
      toast(context, 'Deal categories saved.');
    } catch (e) {
      if (mounted) toast(context, '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final changed = _changed;
    return PopScope(
      canPop: !changed,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final leave = await showDialog<bool>(
          context: context,
          builder: (dialog) => AlertDialog(
            title: const Text('Leave without saving?'),
            content: const Text('Your changes to the categories are not saved yet.'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(dialog, false), child: const Text('Stay')),
              FilledButton(onPressed: () => Navigator.pop(dialog, true), child: const Text('Leave')),
            ],
          ),
        );
        if (leave == true && context.mounted) Navigator.pop(context);
      },
      child: Scaffold(
        backgroundColor: Brand.page,
        appBar: AppBar(title: const Text('Deal categories')),
        bottomNavigationBar: changed
            ? SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                  child: FilledButton(onPressed: _saving ? null : _save, child: Text(_saving ? 'Saving…' : 'Save categories')),
                ),
              )
            : null,
        body: _saved == null
            ? Center(
                child: _error.isEmpty
                    ? const CircularProgressIndicator()
                    : Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: [Text(_error, textAlign: TextAlign.center), const SizedBox(height: 12), OutlinedButton(onPressed: _load, child: const Text('Try again'))])),
              )
            : ListView(
                padding: const EdgeInsets.only(bottom: 24),
                children: [
                  Container(
                    color: Colors.white,
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
                    child: const Text(
                      'Sort your deals, like Bridal: Makeup, Hair. Each deal gets a category and a sub-category, and the reports show sales by them. Renaming keeps the deals in it.',
                      style: TextStyle(color: Brand.textSoft, height: 1.4),
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (_draft.isEmpty)
                    const Padding(padding: EdgeInsets.all(24), child: Text('No categories yet. Add your first one below.', textAlign: TextAlign.center, style: TextStyle(color: Brand.muted))),
                  for (final cat in _draft)
                    Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: Material(
                        color: Colors.white,
                        child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          ListTile(
                            leading: const Icon(Icons.sell_outlined, color: Brand.blue),
                            title: Text('${cat['name']}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16.5)),
                            subtitle: Text(switch ((cat['subs'] as List).length) { 0 => 'No sub-categories', 1 => '1 sub-category', final n => '$n sub-categories' }),
                            onTap: () => _rename(cat, _draft, 'category'),
                            trailing: IconButton(
                              tooltip: 'Remove ${cat['name']}',
                              icon: const Icon(Icons.delete_outline, color: Brand.muted),
                              onPressed: () => setState(() => _draft.remove(cat)),
                            ),
                          ),
                          for (final sub in (cat['subs'] as List).cast<Map<String, dynamic>>())
                            ListTile(
                              contentPadding: const EdgeInsets.only(left: 56, right: 4),
                              title: Text('${sub['name']}'),
                              onTap: () => _rename(sub, cat['subs'] as List, 'sub-category'),
                              trailing: IconButton(
                                tooltip: 'Remove ${sub['name']}',
                                icon: const Icon(Icons.close, color: Brand.muted, size: 20),
                                onPressed: () => setState(() => (cat['subs'] as List).remove(sub)),
                              ),
                            ),
                          Padding(
                            padding: const EdgeInsets.fromLTRB(48, 0, 8, 6),
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: TextButton.icon(onPressed: () => _addSub(cat), icon: const Icon(Icons.add, size: 18), label: const Text('Add sub-category')),
                            ),
                          ),
                        ],
                      ),
                      ),
                    ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                    child: OutlinedButton.icon(onPressed: _addCategory, icon: const Icon(Icons.add), label: const Text('Add category')),
                  ),
                  const Padding(
                    padding: EdgeInsets.fromLTRB(16, 14, 16, 0),
                    child: Text('Tap a name to rename it. Removing a category leaves its deals as "Removed category" in the reports until you give them another one.', style: TextStyle(fontSize: 12.5, color: Brand.muted)),
                  ),
                ],
              ),
      ),
    );
  }
}

/// A name for a category or sub-category (its own text box, freed with the dialog).
class _NameDialog extends StatefulWidget {
  const _NameDialog({required this.title, required this.initial, required this.hint});
  final String title;
  final String initial;
  final String hint;
  @override
  State<_NameDialog> createState() => _NameDialogState();
}

class _NameDialogState extends State<_NameDialog> {
  late final _text = TextEditingController(text: widget.initial);
  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _done() => Navigator.pop(context, _text.text.replaceAll(RegExp(r'\s+'), ' ').trim());

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _text,
      autofocus: true,
      maxLength: 40,
      textCapitalization: TextCapitalization.sentences,
      decoration: InputDecoration(hintText: widget.hint),
      onSubmitted: (_) => _done(),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Back')),
      FilledButton(onPressed: _done, child: const Text('Save')),
    ],
  );
}
