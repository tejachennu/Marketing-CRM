import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'release_helpers.dart';

/// The owner sets what an agent can do in the connector in use (owner, 30 Nov 2026: "team management perfect ...
/// how access should be"): More → Team members → the person → What they can do in Front Desk.
void main() {
  final r = releaseApp(billing: 'paid');

  testWidgets('the owner gives an agent "Cancel bills" and the server keeps it', (tester) async {
    await useApp(tester, r.app, () async {
      await tapText(tester, 'More');
      await tapText(tester, 'Team members');
      await tapText(tester, 'Ravi');
      expect(await reach(tester, find.text('What they can do in Front Desk')), findsOneWidget);
      // Standard for agents: discounts on, cancelling bills off
      final cancel = find.widgetWithText(SwitchListTile, 'Cancel bills');
      expect(await reach(tester, cancel), findsOneWidget);
      expect(tester.widget<SwitchListTile>(cancel).value, isFalse);
      expect(tester.widget<SwitchListTile>(find.widgetWithText(SwitchListTile, 'Give discounts on bills')).value, isTrue);
      await tester.ensureVisible(cancel);
      await tester.pump();
      await tester.tap(cancel, warnIfMissed: false);
      await settle(tester);
      expect(tester.widget<SwitchListTile>(cancel).value, isTrue);
      final saved = (await tester.runAsync(() => r.backend.get('/api/teammates', {'organizationId': r.app.orgId})))!;
      final ravi = (saved['teammates'] as List).cast<Map>().firstWhere((p) => p['full_name'] == 'Ravi');
      expect((ravi['access'] as Map)['desk_cancel_bill'], isTrue);
      expect((ravi['can'] as Map)['desk_cancel_bill'], isTrue);
    });
  });
}
