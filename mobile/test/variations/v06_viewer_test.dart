import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 06: Viewer: looks only, every change refused.
void main() => variationChecks('viewer', () => DemoBackend(staff: true, viewer: true));
