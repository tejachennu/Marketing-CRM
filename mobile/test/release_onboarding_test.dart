import 'package:flutter_test/flutter_test.dart';

import 'release_helpers.dart';

/// Right after sign-up: the two connectors (both on the business's own WhatsApp), then the pick of one.
void main() {
  final r = releaseApp(newSignup: true);

  testWidgets('new account: slides, then pick E-commerce (small phone)', (tester) async {
    await useApp(tester, r.app, width: 320, height: 640, () async {
      expect(r.app.needsOnboarding, isTrue);
      // First: short videos on how we help, English on screen, the voice in English, Telugu or Hindi
      expect(find.text('Welcome! Your free trial has started'), findsOneWidget);
      expect(find.text('How we grow your business'), findsOneWidget);
      await tapText(tester, 'తెలుగు');
      expect(find.text('How we grow your business'), findsOneWidget, reason: 'Telugu changes only the voice, the words stay English');
      expect(find.text('మీ బిజినెస్‌ని మేము ఎలా పెంచుతాం'), findsNothing);
      await tapText(tester, 'English');
      await tapText(tester, 'Next');
      expect(find.text('Front Desk'), findsWidgets);
      expect(await reach(tester, find.textContaining('we run your Instagram, Facebook and Google ads')), findsOneWidget);
      await tapText(tester, 'Next');
      expect(find.text('E-commerce'), findsWidgets);
      await tapText(tester, 'Next');
      // The last page: which connector, with who it is for; no "without WhatsApp" choice any more
      expect(find.text('Pick what fits your business'), findsOneWidget);
      expect(await reach(tester, find.textContaining('Shops, boutiques', findRichText: true)), findsOneWidget);
      await tapText(tester, 'E-commerce');
      expect(await reach(tester, find.textContaining('your own WhatsApp Business number')), findsOneWidget);
      expect(find.textContaining('₹300'), findsNothing);
      await tapText(tester, 'Start using the app');
      expect(r.app.needsOnboarding, isFalse);
      expect(r.app.storeOn, isTrue, reason: 'E-commerce is the connector in use');
      // Then, once: our team offers to set it up on a call
      expect(find.text('Our team will set it up for you'), findsOneWidget);
      expect(r.app.needsSetupAsk, isTrue);
      await tapText(tester, 'Evening');
      await tapText(tester, 'Yes, call me');
      expect(find.text('Thank you!'), findsOneWidget);
      expect(find.textContaining('Our team will call you on +919876543210 in the evening'), findsOneWidget);
      await tapText(tester, 'Start using the app');
      expect(r.app.needsSetupAsk, isFalse);
    });
  });
}
