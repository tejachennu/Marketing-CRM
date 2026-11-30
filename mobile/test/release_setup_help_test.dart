import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/ui/setup_help.dart';

import 'release_helpers.dart';

/// A business that has not set up yet (WhatsApp not connected) sees the videos and our free setup help (owner,
/// 1 Dec 2026: "for unsetup user show the demo videos and the contact us for the setup"); × hides it for a week.
void main() {
  final r = releaseApp(billing: 'paid', whatsapp: false);

  testWidgets('not set up: videos and setup help on Front Desk, hidden for a week with ×', (tester) async {
    expect(r.app.needsSetupHelp, isTrue);
    await useApp(tester, r.app, () async {
      expect(find.byType(SetupHelpCard), findsOneWidget);
      expect(find.text('Get free setup help'), findsOneWidget);
      expect(find.text('How we grow your business'), findsOneWidget);
      await tester.tap(find.byTooltip('Hide for now'));
      await settle(tester);
      expect(find.byType(SetupHelpCard), findsNothing);
      expect(r.app.setupHelpHidden, isTrue);
    });
  });
}
