import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 02: Owner, Front Desk without appointments (walk-in shop).
void main() => variationChecks('walk_in', () => DemoBackend(appointments: false));
