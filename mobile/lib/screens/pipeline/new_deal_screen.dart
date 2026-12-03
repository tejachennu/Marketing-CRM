import 'dart:async';

import 'package:flutter/material.dart';

import '../../data/app_state.dart';
import '../../data/format.dart';
import '../../data/pipeline_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import 'pipeline_parts.dart';

/// A new deal: find the customer by number or name (or add them), name the deal, its value, stage, who has it and when
/// to follow up. Returns the saved deal.
class NewDealScreen extends StatefulWidget {
  const NewDealScreen({super.key});
  @override
  State<NewDealScreen> createState() => _NewDealScreenState();
}

class _NewDealScreenState extends State<NewDealScreen> {
  final _lookup = TextEditingController();
  final _title = TextEditingController();
  final _value = TextEditingController();
  final _name = TextEditingController();
  final _company = TextEditingController();
  final _description = TextEditingController();
  // The business's deal categories, and the picked one
  List<Map<String, dynamic>> _categories = const [];
  String? _category;
  String? _sub;
  String _phone = '';
  List<Map<String, dynamic>> _matches = const [];
  Map<String, dynamic>? _picked;
  String? _stage;
  String? _owner;
  bool _ownerSet = false;
  String _priority = 'medium';
  String _follow = 'tomorrow';
  bool _saving = false;
  String _error = '';
  Timer? _debounce;
  int _ask = 0;

  @override
  void dispose() {
    _debounce?.cancel();
    for (final c in [_lookup, _title, _value, _name, _company, _description]) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final app = AppScope.read(context);
      try {
        final data = await app.backend.get('/api/pipeline/settings', {'organizationId': app.orgId});
        if (mounted) setState(() => _categories = readCategories((data['settings'] as Map?)?['categories']));
      } catch (_) {}
    });
  }

  void _search(String text) {
    _debounce?.cancel();
    final typed = text.trim();
    if (typed.length < 2) return setState(() => _matches = const []);
    _debounce = Timer(const Duration(milliseconds: 300), () async {
      final app = AppScope.read(context);
      final ask = ++_ask;
      try {
        final data = await app.backend.get('/api/pipeline/contacts', {'organizationId': app.orgId, 'q': typed});
        if (mounted && ask == _ask) setState(() => _matches = [for (final c in (data['contacts'] as List? ?? const [])) Map<String, dynamic>.from(c as Map)]);
      } catch (_) {
        if (mounted && ask == _ask) setState(() => _matches = const []);
      }
    });
  }

  Future<void> _save(PipelineBoot boot) async {
    final typed = _lookup.text.trim();
    final digits = typed.replaceAll(RegExp(r'\D'), '');
    final looksLikeNumber = digits.length >= 6 && digits.length >= typed.replaceAll(RegExp(r'[\s+()-]'), '').length - 1;
    final name = _name.text.trim().isNotEmpty ? _name.text.trim() : (looksLikeNumber ? '' : typed);
    final phone = _phone.isNotEmpty ? _phone : (looksLikeNumber ? typed : '');
    if (_picked == null && name.isEmpty && phone.isEmpty) return setState(() => _error = 'Who is the deal with? Type their number or name.');
    if (_title.text.trim().isEmpty) return setState(() => _error = 'Give the deal a name, like "500 shirts for Mehta Exports".');
    setState(() {
      _saving = true;
      _error = '';
    });
    final app = AppScope.read(context);
    try {
      final data = await app.ask('/api/pipeline/leads', {
        if (_picked != null) 'contact_id': _picked!['id'] else 'contact': {'name': name, 'phone': phone, 'company': _company.text.trim()},
        'title': _title.text.trim(),
        'value': _value.text.trim().isEmpty ? null : _value.text.trim(),
        'pipeline_stage_id': _stage ?? (boot.stages.isEmpty ? null : boot.stages.first['id']),
        'priority': _priority,
        'source': 'other',
        if (boot.canAssign) 'assigned_to': _ownerSet ? _owner : boot.me,
        'next_follow_up_at': _follow == 'none' ? null : followUpPreset(_follow, DateTime.now()).toIso8601String(),
        if (_description.text.trim().isNotEmpty) 'description': _description.text.trim(),
        if (_category != null) ...{'category_id': _category, 'subcategory_id': _sub},
      });
      if (!mounted) return;
      toast(context, 'Deal added.');
      Navigator.pop(context, Map<String, dynamic>.from(data['lead'] as Map));
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final boot = PipelineBoot.of(app);
    final typed = _lookup.text.trim();
    return Scaffold(
      appBar: AppBar(title: const Text('New deal')),
      bottomNavigationBar: KeyboardBar.wrap(
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: FilledButton.icon(
              onPressed: _saving ? null : () => _save(boot),
              icon: const Icon(Icons.add),
              label: Text(_saving ? 'Saving…' : 'Add deal'),
            ),
          ),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          const Text('Customer', style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          if (_picked != null)
            Container(
              padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
              decoration: BoxDecoration(color: Brand.blueSoft, borderRadius: BorderRadius.circular(12), border: Border.all(color: Brand.blue)),
              child: Row(
                children: [
                  Avatar('${_picked!['name']}', size: 36),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${_picked!['name']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                        Text([showPhone(_picked!['phone']), if (_picked!['company'] != null) '${_picked!['company']}'].where((s) => s.isNotEmpty).join(' · '), style: const TextStyle(color: Brand.muted, fontSize: 13)),
                      ],
                    ),
                  ),
                  IconButton(tooltip: 'Choose someone else', onPressed: () => setState(() => _picked = null), icon: const Icon(Icons.close)),
                ],
              ),
            )
          else ...[
            TextField(controller: _lookup, onChanged: (v) {
              _search(v);
              setState(() {});
            }, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Mobile number or name')),
            for (final m in _matches)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Avatar('${m['name']}', size: 34),
                title: Text('${m['name']}'),
                subtitle: Text([showPhone(m['phone']), if (m['company'] != null) '${m['company']}'].where((s) => s.isNotEmpty).join(' · ')),
                onTap: () => setState(() {
                  _picked = m;
                  _matches = const [];
                }),
              ),
            if (typed.length >= 2) ...[
              const SizedBox(height: 8),
              Text(_matches.isEmpty ? 'New customer (saved to Contacts too)' : 'Or add someone new', style: const TextStyle(color: Brand.muted, fontSize: 13)),
              const SizedBox(height: 6),
              TextField(controller: _name, decoration: const InputDecoration(labelText: 'Name')),
              const SizedBox(height: 8),
              PhoneField(value: _phone, onChanged: (v) => _phone = v),
              const SizedBox(height: 8),
              TextField(controller: _company, decoration: const InputDecoration(labelText: 'Company (not a must)')),
            ],
          ],
          const SizedBox(height: 16),
          TextField(controller: _title, maxLength: 120, decoration: const InputDecoration(labelText: 'Deal name', hintText: '500 shirts for Mehta Exports')),
          TextField(controller: _value, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: 'Value (${currencySymbol()})', hintText: '85000')),
          const SizedBox(height: 12),
          if (boot.stages.isNotEmpty)
            DropdownButtonFormField<String>(
              initialValue: _stage ?? '${boot.stages.first['id']}',
              decoration: const InputDecoration(labelText: 'Stage'),
              items: [for (final s in boot.stages) DropdownMenuItem(value: '${s['id']}', child: Text('${s['name']}'))],
              onChanged: (v) => setState(() => _stage = v),
            ),
          if (boot.canAssign) ...[
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _ownerSet ? (_owner ?? '') : boot.me,
              decoration: const InputDecoration(labelText: 'Who has it'),
              items: [
                const DropdownMenuItem(value: '', child: Text('No owner')),
                for (final m in boot.takersWith(_ownerSet ? _owner : boot.me))
                  DropdownMenuItem(value: '${m['id']}', child: Text(m['id'] == boot.me ? '${m['full_name'] ?? 'Me'} (me)' : '${m['full_name'] ?? m['email']}')),
              ],
              onChanged: (v) => setState(() {
                _ownerSet = true;
                _owner = v == null || v.isEmpty ? null : v;
              }),
            ),
          ],
          // Its category (set up in Deals → Deal categories)
          if (_categories.isNotEmpty) ...[
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _category ?? '',
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Category'),
              items: [
                const DropdownMenuItem(value: '', child: Text('No category')),
                for (final c in _categories) DropdownMenuItem(value: '${c['id']}', child: Text('${c['name']}', overflow: TextOverflow.ellipsis)),
              ],
              onChanged: (v) => setState(() {
                _category = v == null || v.isEmpty ? null : v;
                _sub = null;
              }),
            ),
            if (_category != null && ((_categories.firstWhere((c) => c['id'] == _category, orElse: () => const {'subs': []})['subs'] as List).isNotEmpty)) ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                key: ValueKey('sub-$_category'),
                initialValue: _sub ?? '',
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Sub-category'),
                items: [
                  const DropdownMenuItem(value: '', child: Text('None')),
                  for (final sub in (_categories.firstWhere((c) => c['id'] == _category)['subs'] as List).cast<Map>())
                    DropdownMenuItem(value: '${sub['id']}', child: Text('${sub['name']}', overflow: TextOverflow.ellipsis)),
                ],
                onChanged: (v) => setState(() => _sub = v == null || v.isEmpty ? null : v),
              ),
            ],
          ],
          const SizedBox(height: 12),
          TextField(
            controller: _description,
            minLines: 2,
            maxLines: 5,
            maxLength: 2000,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: 'Description (not a must)', hintText: 'What the customer wants, like: 3 sittings before the wedding'),
          ),
          const SizedBox(height: 16),
          const Text('Priority', style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          Wrap(spacing: 8, children: [for (final p in dealPriorities) ChoiceChip(label: Text(priorityLabels[p]!), selected: _priority == p, onSelected: (_) => setState(() => _priority = p))]),
          const SizedBox(height: 16),
          const Text('Follow up', style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [for (final (id, label) in [...followPresets, ('none', 'Not now')]) ChoiceChip(label: Text(label), selected: _follow == id, onSelected: (_) => setState(() => _follow = id))],
          ),
          if (_error.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(_error, style: const TextStyle(color: Brand.red, fontWeight: FontWeight.w600)),
          ],
        ],
      ),
    );
  }
}
