import 'package:flutter_test/flutter_test.dart';
import 'app_test.dart' as base;

void main() {
  test('A new campaign (its own local id as the once-only label) is created and started', () async {
    final (app, _) = await base.makeApp();
    final localId = 'local_abc123';
    await app.enqueue(kind: 'campaign', label: 'C', path: '/api/campaigns', localId: localId, resultIdPath: 'campaign.id', body: {
      'organizationId': app.orgId, 'name': 'Test', 'templateName': 'diwali_offer', 'templateBody': 'Hi', 'channel': 'whatsapp',
      'audience': [{'phone': '+919800000001', 'name': 'A'}], 'client_ref': localId,
    });
    await app.enqueue(kind: 'campaign_run', label: 'S', path: '/api/campaigns/run', body: {'campaignId': localId});
    await app.flush().timeout(const Duration(seconds: 10));
    expect(app.waitingCount, 0);
  });
}
