import 'package:wama_mobile/data/demo_backend.dart';

import '../variation_check.dart';

/// Release check, variation 05: Agent: sees only their own chats and deals, no settings.
void main() => variationChecks('agent', () => DemoBackend(staff: true));
