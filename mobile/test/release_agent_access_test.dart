import 'package:flutter_test/flutter_test.dart';

import 'release_helpers.dart';

/// An agent with the standard switches: no Front Desk setup, team numbers or Team members in More; discounts on bills
/// stay (the standard), and the profile says so (server: lib/team-permissions.ts).
void main() {
  final r = releaseApp(billing: 'paid', staff: true);

  testWidgets('an agent sees only what they may use', (tester) async {
    expect(r.app.allowed('desk_discount'), isTrue);
    expect(r.app.allowed('desk_cancel_bill'), isFalse);
    expect(r.app.allowed('desk_setup'), isFalse);
    expect(r.app.allowed('shop_refunds'), isFalse);
    await useApp(tester, r.app, () async {
      await tapText(tester, 'More');
      expect(await reach(tester, find.text('Sign out')), findsWidgets);
      expect(find.text('Front Desk setup'), findsNothing);
      expect(find.text('Team members'), findsNothing);
      expect(find.text('Attendance'), findsNothing);
    });
  });
}
