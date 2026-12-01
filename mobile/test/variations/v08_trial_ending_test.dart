import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 08: Owner, last 2 days of the free trial.
void main() => variationChecks('trial_ending', () => DemoBackend(billing: 'trial2'));
