import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 10: Owner, loaded once then the phone went offline.
void main() => variationChecks('offline', () => DemoBackend(), afterLoad: (demo) => demo.offline = true);
