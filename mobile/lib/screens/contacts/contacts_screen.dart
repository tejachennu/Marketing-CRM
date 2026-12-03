import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/app_state.dart';
import '../../data/format.dart';
import '../../ui/skeleton.dart';
import '../../ui/theme.dart';
import '../../ui/validate.dart';
import '../../ui/widgets.dart';
import '../chats/chat_screen.dart';

List<Map<String, dynamic>> contactsOf(AppState app) {
  final waiting = [
    for (final item in app.pending('contact'))
      {
        'id': item.id,
        'first_name': item.body['firstName'],
        'last_name': item.body['lastName'],
        'phone_number': item.body['phoneNumber'],
        'email': item.body['email'],
        'tags': item.body['tags'] ?? [],
        '_waiting': true,
        '_failed': item.state.name == 'failed',
      },
  ];
  final saved = [for (final c in ((app.cached('contacts') ?? const {})['contacts'] as List? ?? const [])) Map<String, dynamic>.from(c)];
  return [...waiting.reversed, ...saved];
}

/// The last 10 digits of a number, as the server compares them (with or without the country code).
String _phoneKey(Object? phone) {
  final digits = '${phone ?? ''}'.replaceAll(RegExp(r'\D'), '');
  return digits.length > 10 ? digits.substring(digits.length - 10) : digits;
}

/// Contacts, searchable offline; new ones are saved on the phone and sync later.
class ContactsScreen extends StatefulWidget {
  const ContactsScreen({super.key});
  @override
  State<ContactsScreen> createState() => _ContactsScreenState();
}

class _ContactsScreenState extends State<ContactsScreen> {
  String _query = '';
  String? _tag;

  /// The phone keeps the newest 500 contacts; a search also asks the server when there are more.
  List<Map<String, dynamic>> _found = const [];
  bool _searching = false;
  Timer? _wait;

  @override
  void dispose() {
    _wait?.cancel();
    super.dispose();
  }

  /// All the business's contacts, as the server counts them.
  int _total(AppState app) => ((app.cached('contacts')?['count'] as num?) ?? 0).toInt();

  void _search(AppState app, String value) {
    final q = value.trim();
    setState(() {
      _query = q;
      _found = const [];
    });
    _wait?.cancel();
    final saved = (app.cached('contacts')?['contacts'] as List? ?? const []).length;
    // Every contact is on the phone already: the search there is enough
    if (q.length < 2 || _total(app) <= saved) return;
    _wait = Timer(const Duration(milliseconds: 400), () => _searchServer(app, q));
  }

  Future<void> _searchServer(AppState app, String q) async {
    if (!app.online || !mounted) return;
    setState(() => _searching = true);
    try {
      final data = await app.backend.get('/api/contacts', {'organizationId': app.orgId, 'search': q, 'limit': '50'});
      if (mounted && q == _query) setState(() => _found = [for (final c in (data['contacts'] as List? ?? const [])) Map<String, dynamic>.from(c as Map)]);
    } catch (_) {
      // The contacts on the phone are still searched
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final all = contactsOf(app);
    final tags = <String>{
      for (final c in all)
        for (final t in (c['tags'] as List? ?? const [])) '$t',
    }.toList()..sort();
    final q = _query.toLowerCase();
    final digits = _query.replaceAll(RegExp(r'\D'), '');
    final shown = all.where((c) {
      if (_tag != null && !(c['tags'] as List? ?? const []).contains(_tag)) return false;
      if (q.isEmpty) return true;
      return contactName(c).toLowerCase().contains(q) || (digits.length >= 3 && '${c['phone_number'] ?? ''}'.replaceAll(RegExp(r'\D'), '').contains(digits));
    }).toList();
    // Contacts the server found for the search that are not on the phone
    if (q.isNotEmpty) {
      final ids = {for (final c in shown) c['id']};
      shown.addAll(_found.where((c) => !ids.contains(c['id']) && (_tag == null || (c['tags'] as List? ?? const []).contains(_tag))));
    }
    // The server's count (the phone keeps only the newest ones), plus new ones still waiting to sync
    final waiting = all.where((c) => c['_waiting'] == true).length;
    final count = _total(app) + waiting > all.length ? _total(app) + waiting : all.length;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: Text('Contacts · $count')),
      floatingActionButton: app.can('write')
          ? FloatingActionButton.extended(
              heroTag: 'fab-contacts',
              backgroundColor: Brand.blue,
              foregroundColor: Colors.white,
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const NewContactScreen())),
              icon: const Icon(Icons.person_add_alt_1),
              label: const Text('Add contact', style: TextStyle(fontWeight: FontWeight.w700)),
            )
          : null,
      body: Column(
        children: [
          const SyncBanner(cacheKey: 'contacts'),
          SearchField(hint: 'Search name or number', onChanged: (v) => _search(app, v)),
          if (_searching) const LinearProgressIndicator(minHeight: 2),
          if (tags.isNotEmpty)
            FilterChips(
              children: [
                ChoiceChip(label: const Text('Everyone'), selected: _tag == null, onSelected: (_) => setState(() => _tag = null)),
                for (final t in tags) ChoiceChip(label: Text(t), selected: _tag == t, onSelected: (_) => setState(() => _tag = t)),
              ],
            ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: app.syncNow,
              child: app.isLoading('contacts')
                  ? const SkeletonList()
                  : shown.isEmpty
                  ? ListView(
                      children: const [EmptyState(icon: Icons.people_outline, title: 'No contacts found', text: 'Try another name or number.')],
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.only(bottom: 96),
                      itemCount: shown.length,
                      separatorBuilder: (_, _) => const Divider(indent: 72),
                      itemBuilder: (context, index) {
                        final c = shown[index];
                        final tags = (c['tags'] as List? ?? const []);
                        // (Material, not a coloured box: a tappable row shows its tap ripple on it)
                        return Material(
                          color: Colors.white,
                          child: ListTile(
                            onTap: () => _showContact(context, app, c),
                            contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                            leading: Avatar(contactName(c), size: 42),
                            title: Text(contactName(c), style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text('${c['phone_number'] ?? ''}'.isEmpty ? 'No number' : showPhone(c['phone_number']), style: const TextStyle(color: Brand.muted)),
                            trailing: c['_waiting'] == true
                                ? WaitingPill(failed: c['_failed'] == true)
                                : tags.isEmpty
                                ? null
                                : Pill('${tags.first}', tone: tags.first == 'VIP' ? PillTone.blue : PillTone.grey),
                          ),
                        );
                      },
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

/// A contact's details, with Call, their WhatsApp chat (when there is one) and Copy number.
void _showContact(BuildContext context, AppState app, Map<String, dynamic> c) {
  final phone = '${c['phone_number'] ?? ''}';
  final email = '${c['email'] ?? ''}'.trim();
  final tags = [for (final t in (c['tags'] as List? ?? const [])) '$t'];
  final key = _phoneKey(phone);
  // Their WhatsApp chat on the phone: by the contact, else by the number (last 10 digits)
  final chat = c['_waiting'] == true
      ? null
      : app.chatsOf('whatsapp').cast<Map<String, dynamic>?>().firstWhere((ch) {
          final contact = (ch!['contact'] as Map?) ?? const {};
          return (contact['id'] != null && contact['id'] == c['id']) || (key.length >= 10 && _phoneKey(contact['phone_number']) == key);
        }, orElse: () => null);
  showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheet) => SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Avatar(contactName(c), size: 48),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(contactName(c), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                      Text(phone.isEmpty ? 'No number' : showPhone(phone), style: const TextStyle(color: Brand.muted)),
                      if (email.isNotEmpty) Text(email, style: const TextStyle(color: Brand.muted)),
                    ],
                  ),
                ),
              ],
            ),
            if (tags.isNotEmpty) ...[
              const SizedBox(height: 10),
              Wrap(spacing: 6, runSpacing: 6, children: [for (final t in tags) Pill(t, tone: t == 'VIP' ? PillTone.blue : PillTone.grey)]),
            ],
            if (c['_waiting'] == true) ...[
              const SizedBox(height: 10),
              const Text('Saved on the phone. It syncs when you are online.', style: TextStyle(color: Brand.muted)),
            ],
            const SizedBox(height: 16),
            if (chat != null) ...[
              FilledButton.icon(
                onPressed: () {
                  Navigator.pop(sheet);
                  Navigator.push(context, MaterialPageRoute(builder: (_) => ChatScreen(conversation: chat)));
                },
                icon: const Icon(Icons.chat_outlined),
                label: const Text('Open their chat'),
              ),
              const SizedBox(height: 8),
            ],
            if (phone.isNotEmpty && !phone.startsWith('ig:')) ...[
              OutlinedButton.icon(
                onPressed: () async {
                  final called = await launchUrl(Uri.parse('tel:${phone.replaceAll(RegExp(r'[^0-9+]'), '')}')).catchError((_) => false);
                  if (!called && sheet.mounted) toast(sheet, 'This phone cannot make calls.');
                },
                icon: const Icon(Icons.call_outlined),
                label: const Text('Call'),
              ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: () {
                  Clipboard.setData(ClipboardData(text: phone));
                  Navigator.pop(sheet);
                  toast(context, 'Number copied.');
                },
                icon: const Icon(Icons.copy),
                label: const Text('Copy number'),
              ),
            ],
            if (chat == null && c['_waiting'] != true) ...[
              const SizedBox(height: 10),
              const Text('No WhatsApp chat with them yet. A chat starts when they write to you or get a campaign.', style: TextStyle(fontSize: 12.5, color: Brand.muted)),
            ],
          ],
        ),
      ),
    ),
  );
}

class NewContactScreen extends StatefulWidget {
  const NewContactScreen({super.key});
  @override
  State<NewContactScreen> createState() => _NewContactScreenState();
}

class _NewContactScreenState extends State<NewContactScreen> {
  final _first = TextEditingController();
  final _last = TextEditingController();
  final _email = TextEditingController();
  String _phone = '';
  final Set<String> _tags = {};
  bool _tried = false;
  // A second tap while the first save is queued would add the contact twice
  bool _saving = false;

  @override
  void dispose() {
    _first.dispose();
    _last.dispose();
    _email.dispose();
    super.dispose();
  }

  String? get _firstError => _tried ? textError(_first.text, what: 'a first name', max: 40) : null;
  String? get _phoneErr => _tried ? phoneError(_phone, required: true) : null;
  String? get _emailErr => _tried ? emailError(_email.text) : null;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final known = <String>{
      for (final c in contactsOf(app))
        for (final t in (c['tags'] as List? ?? const [])) '$t',
      'VIP',
      'Regular',
      'New',
    }.toList()..sort();
    return Scaffold(
      appBar: AppBar(title: const Text('New contact')),
      body: Column(
        children: [
          const SyncBanner(),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _first,
                        textCapitalization: TextCapitalization.words,
                        onChanged: (_) => _tried ? setState(() {}) : null,
                        decoration: InputDecoration(labelText: 'First name', errorText: _firstError),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _last,
                        textCapitalization: TextCapitalization.words,
                        decoration: const InputDecoration(labelText: 'Last name'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                PhoneField(value: _phone, onChanged: (v) => setState(() => _phone = v), label: 'WhatsApp number', errorText: _phoneErr),
                const SizedBox(height: 12),
                TextField(
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  onChanged: (_) => _tried ? setState(() {}) : null,
                  decoration: InputDecoration(labelText: 'Email (optional)', errorText: _emailErr),
                ),
                const SectionLabel('Tags'),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [for (final t in known) ChoiceChip(label: Text(t), selected: _tags.contains(t), onSelected: (on) => setState(() => on ? _tags.add(t) : _tags.remove(t)))],
                ),
                const SizedBox(height: 10),
                const Text('Tags let you send a campaign to a group, like VIP customers.', style: TextStyle(fontSize: 12.5, color: Brand.muted)),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: KeyboardBar.wrap(SafeArea(
        top: false,
        child: Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          decoration: const BoxDecoration(
            color: Colors.white,
            border: Border(top: BorderSide(color: Brand.line)),
          ),
          child: FilledButton.icon(
            onPressed: _saving
                ? null
                : () async {
              setState(() => _tried = true);
              if (_firstError != null || _phoneErr != null || _emailErr != null) return;
              // The same number twice makes two chats for one customer (compared by the last 10 digits, like the server)
              final key = _phoneKey(_phone);
              final already = contactsOf(app).cast<Map<String, dynamic>?>().firstWhere((c) => key.isNotEmpty && _phoneKey(c!['phone_number']) == key, orElse: () => null);
              if (already != null) return toast(context, '${contactName(already)} already has this number.');
              final name = '${_first.text.trim()} ${_last.text.trim()}'.trim();
              setState(() => _saving = true);
              await app.enqueue(
                kind: 'contact',
                label: 'New contact: $name',
                path: '/api/contacts',
                body: {'organizationId': app.orgId, 'firstName': _first.text.trim(), 'lastName': _last.text.trim(), 'phoneNumber': _phone, 'email': _email.text.trim(), 'tags': _tags.toList()},
              );
              if (!context.mounted) return;
              toast(context, app.online ? '$name saved.' : '$name saved on the phone. It syncs when you are online.');
              Navigator.pop(context);
            },
            icon: const Icon(Icons.check),
            label: const Text('Save contact'),
          ),
        ),
      )),
    );
  }
}
