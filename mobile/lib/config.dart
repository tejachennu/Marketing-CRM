import 'package:flutter/foundation.dart' show kDebugMode;

/// Settings passed at build time with --dart-define. No secrets live in the code:
///   API_BASE           where the WAMA CRM web app runs (default: production)
///   SUPABASE_URL       the Supabase project URL (for signing in)
///   SUPABASE_ANON_KEY  the Supabase public (anon) key
///   DEMO=true          run on sample data, no account needed (for previews and screenshots)
///   STORE=true         a Play Store / App Store build: WAMA plans and top-ups are bought on the website,
///                      so the app shows them but has no buy buttons (the stores' rules)
///   APP_VERSION        the version sent with error reports (keep in step with pubspec.yaml's version)
class AppConfig {
  static const apiBase = String.fromEnvironment('API_BASE', defaultValue: 'https://wamacrm.magnetora.in');
  static const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
  static const demo = bool.fromEnvironment('DEMO');
  static const store = bool.fromEnvironment('STORE');
  static const version = String.fromEnvironment('APP_VERSION', defaultValue: '1.0.0+1');

  /// Release builds talk only to encrypted (https) addresses; plain http is allowed only while developing
  /// (an emulator's local server). Anything else is treated as not set up.
  static bool safeAddress(String url) {
    final uri = Uri.tryParse(url.trim());
    if (uri == null || uri.host.isEmpty) return false;
    return uri.scheme == 'https' || (kDebugMode && uri.scheme == 'http');
  }

  /// Links the app may hand to the phone: web pages, calls, email and WhatsApp only. A link inside a customer's message
  /// such as intent:, file:, content: or javascript: could start another app or read files, so it is never opened.
  static bool openableLink(String url) {
    final uri = Uri.tryParse(url.trim());
    if (uri == null) return false;
    return switch (uri.scheme.toLowerCase()) {
      'https' || 'http' => uri.host.isNotEmpty,
      'tel' || 'mailto' || 'sms' || 'whatsapp' => true,
      _ => false,
    };
  }
}
