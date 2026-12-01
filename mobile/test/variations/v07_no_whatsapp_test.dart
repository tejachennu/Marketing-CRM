import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 07: Owner, WhatsApp not connected yet.
void main() => variationChecks('no_whatsapp', () => DemoBackend(whatsapp: false));
