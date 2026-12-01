import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 03: Owner, E-commerce business.
void main() => variationChecks('shop', () => DemoBackend(connector: 'ecommerce'));
