import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 01: Owner, Front Desk with appointments, Sales Pipeline on, trial.
void main() => variationChecks('owner_desk', () => DemoBackend());
