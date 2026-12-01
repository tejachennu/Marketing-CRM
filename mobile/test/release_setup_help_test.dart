import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/ui/setup_help.dart';

import 'release_helpers.dart';

/// A business that has not set up yet (WhatsApp not connected) sees only the videos (owner,
/// 1 Dec 2026: "for the unsetuped one don't show anything only show the videos"); × hides it for a week.
void main() {
  final r = releaseApp(billing: 'paid', whatsapp: false);

  testWidgets('not set up: only the videos on Front Desk, hidden for a week with ×', (tester) async {
    expect(r.app.needsSetupHelp, isTrue);
    await useApp(tester, r.app, () async {
      expect(find.byType(SetupHelpCard), findsOneWidget);
      expect(find.text('Get free setup help'), findsNothing);
      expect(find.text('WhatsApp us'), findsNothing);
      expect(find.text('See how it works'), findsOneWidget);
      expect(find.text('How we grow your business'), findsOneWidget);
      await tester.tap(find.byTooltip('Hide for now'));
      await settle(tester);
      expect(find.byType(SetupHelpCard), findsNothing);
      expect(r.app.setupHelpHidden, isTrue);
    });
  });
}
