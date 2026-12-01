import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 04: Owner, Front Desk, Sales Pipeline add-on off.
void main() => variationChecks('no_pipeline', () => DemoBackend(pipeline: false));
