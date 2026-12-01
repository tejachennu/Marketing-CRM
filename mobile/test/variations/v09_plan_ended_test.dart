import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 09: Owner, trial over and not paid (the server refuses with 402).
void main() => variationChecks('plan_ended', () => DemoBackend(billing: 'ended'));
