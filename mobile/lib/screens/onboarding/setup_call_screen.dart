import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/app_state.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import '../auth/auth_parts.dart';
import '../more/grow_screen.dart' show growWhatsApp;

/// "Our team will set it up for you" (owner, 30 Nov 2026: "for new users who signup ask them for connect sales they
/// will contact you for the setup"). Shown once after the welcome pages (owners and admins), and from More → Setup
/// help. A yes reaches our sales team as a deal (the website's /api/onboarding, lib/onboarding.ts).
const setupTimes = [('morning', 'Morning', '9 am – 12 pm'), ('afternoon', 'Afternoon', '12 – 4 pm'), ('evening', 'Evening', '4 – 8 pm'), ('any', 'Any time', '')];
const setupLanguages = [('en', 'English'), ('te', 'తెలుగు'), ('hi', 'हिंदी')];
const setupTopics = [
  ('whatsapp', 'Connect our WhatsApp number'),
  ('catalog', 'Add our services or products'),
  ('ai', 'Teach the AI about our business'),
  ('website', 'Our website or online store'),
  ('team', 'Add our team'),
  ('ads', 'Ads and social media'),
];

class SetupCallScreen extends StatefulWidget {
  const SetupCallScreen({super.key, this.firstRun = false});

  /// Right after the welcome pages: no back arrow, and "I'll set it up myself" goes into the app.
  final bool firstRun;
  @override
  State<SetupCallScreen> createState() => _SetupCallScreenState();
}

class _SetupCallScreenState extends State<SetupCallScreen> {
  String _phone = '';
  String _time = 'any';
  String _language = 'en';
  final Set<String> _topics = {'whatsapp'};
  final _note = TextEditingController();
  bool _ownWhatsApp = true;
  String _business = '';
  String? _sentence;
  bool _busy = false;
  String _error = '';
  // The number box starts again once the saved number has come (it reads its value only when made)
  int _phoneLoads = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    try {
      final data = await app.backend.get('/api/onboarding', {'organizationId': app.orgId});
      if (!mounted) return;
      setState(() {
        if (_phone.isEmpty && '${data['phone'] ?? ''}'.isNotEmpty) {
          _phone = '${data['phone']}';
          _phoneLoads++;
        }
        _business = '${data['business'] ?? ''}';
        _ownWhatsApp = (data['plan'] as Map?)?['ownWhatsApp'] != false;
        if (!_ownWhatsApp) _topics.remove('whatsapp');
        // Already asked (from More): show what our team will do
        if (!widget.firstRun) _sentence = (data['setupCall'] as Map?)?['sentence']?.toString();
      });
    } catch (_) {
      // Offline or an older server: the form still works when it comes back
    }
  }

  Future<void> _ask() async {
    final app = AppScope.read(context);
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      final data = await app.ask('/api/onboarding', {
        'organizationId': app.orgId,
        'action': 'setup_call',
        'phone': _phone,
        'time': _time,
        'language': _language,
        'topics': _topics.toList(),
        'note': _note.text.trim(),
      });
      if (!mounted) return;
      setState(() => _sentence = (data['setupCall'] as Map?)?['sentence']?.toString() ?? 'Our team will call you soon.');
    } catch (e) {
      if (mounted) setState(() => _error = friendlyAuthError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _done({bool skipped = false}) async {
    final app = AppScope.read(context);
    if (skipped) {
      try {
        await app.ask('/api/onboarding', {'organizationId': app.orgId, 'action': 'skip_call'});
      } catch (_) {}
    }
    if (widget.firstRun) {
      await app.finishSetupAsk();
    } else if (mounted) {
      Navigator.pop(context);
    }
  }

  Future<void> _whatsApp() async {
    final text = 'Hi, I just signed up${_business.isEmpty ? '' : ' ($_business)'}. Please help me set it up.';
    await launchUrl(Uri.parse('https://wa.me/$growWhatsApp?text=${Uri.encodeComponent(text)}'), mode: LaunchMode.externalApplication).catchError((_) => false);
  }

  Widget _chip(String label, bool on, VoidCallback onTap, {String hint = ''}) => Material(
    color: on ? Brand.blueSoft : Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(12),
      side: BorderSide(color: on ? Brand.blue : Brand.border, width: on ? 1.5 : 1),
    ),
    child: InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (on) const Padding(padding: EdgeInsets.only(right: 6), child: Icon(Icons.check, size: 16, color: Brand.blue)),
                Flexible(child: Text(label, style: TextStyle(fontWeight: FontWeight.w600, color: on ? Brand.blue : Brand.textSoft))),
              ],
            ),
            if (hint.isNotEmpty) Text(hint, style: const TextStyle(fontSize: 12.5, color: Brand.muted)),
          ],
        ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final done = _sentence != null;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: widget.firstRun && !done ? null : AppBar(title: const Text('Setup help'), automaticallyImplyLeading: !widget.firstRun),
      body: SafeArea(
        child: done
            ? Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    children: [
                      Container(
                        width: 72,
                        height: 72,
                        decoration: const BoxDecoration(color: Brand.blueSoft, shape: BoxShape.circle),
                        child: const Icon(Icons.check_circle_outline, size: 38, color: Brand.blue),
                      ),
                      const SizedBox(height: 16),
                      const Text('Thank you!', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 8),
                      Text(_sentence!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, color: Brand.textSoft)),
                      const SizedBox(height: 6),
                      const Text('Meanwhile, the videos in More → How we help your business show what you can do.', textAlign: TextAlign.center, style: TextStyle(color: Brand.muted)),
                      if (!widget.firstRun) ...[
                        const SizedBox(height: 16),
                        TextButton(onPressed: () => setState(() => _sentence = null), child: const Text('Change the details')),
                      ],
                    ],
                  ),
                ),
              )
            : ListView(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
                children: [
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(color: Brand.blueSoft, borderRadius: BorderRadius.circular(18)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.headset_mic_outlined, color: Brand.blue, size: 30),
                        const SizedBox(height: 10),
                        const Text('Our team will set it up for you', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, height: 1.2)),
                        const SizedBox(height: 6),
                        Text(
                          'Free. In one call of about 20 minutes we ${_ownWhatsApp ? 'connect your WhatsApp number, ' : ''}add your services or products, ${_ownWhatsApp ? 'teach the AI about your business ' : ''}and show you around.',
                          style: const TextStyle(color: Brand.textSoft),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),
                  PhoneField(key: ValueKey('phone-$_phoneLoads'), value: _phone, label: 'Number we should call', onChanged: (v) => _phone = v),
                  const SizedBox(height: 18),
                  const Text('Best time to call', style: TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [for (final (id, label, hint) in setupTimes) _chip(label, _time == id, () => setState(() => _time = id), hint: hint)],
                  ),
                  const SizedBox(height: 18),
                  const Text('Language', style: TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [for (final (id, label) in setupLanguages) _chip(label, _language == id, () => setState(() => _language = id))],
                  ),
                  const SizedBox(height: 18),
                  const Text('What should we help with? (pick any)', style: TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final (id, label) in setupTopics)
                        if (_ownWhatsApp || id != 'whatsapp')
                          _chip(label, _topics.contains(id), () => setState(() => _topics.contains(id) ? _topics.remove(id) : _topics.add(id))),
                    ],
                  ),
                  const SizedBox(height: 18),
                  TextField(
                    controller: _note,
                    maxLength: 300,
                    decoration: const InputDecoration(labelText: 'Anything else? (not a must)', hintText: 'Like: we have 3 branches'),
                  ),
                  if (_error.isNotEmpty) Text(_error, style: const TextStyle(color: Brand.red)),
                ],
              ),
      ),
      bottomNavigationBar: KeyboardBar.wrap(
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
            child: done
                ? FilledButton(onPressed: () => _done(), child: Text(widget.firstRun ? 'Start using the app' : 'Done'))
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      FilledButton.icon(
                        onPressed: _busy ? null : _ask,
                        icon: _busy
                            ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                            : const Icon(Icons.headset_mic_outlined),
                        label: const Text('Yes, call me'),
                      ),
                      Row(
                        children: [
                          Expanded(child: TextButton(onPressed: () => _done(skipped: true), child: const Text("I'll set it up myself"))),
                          Expanded(child: TextButton(onPressed: _whatsApp, child: const Text('WhatsApp us now'))),
                        ],
                      ),
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}
