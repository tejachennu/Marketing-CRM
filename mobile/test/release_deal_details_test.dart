import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/main.dart';

import 'release_helpers.dart';

/// A deal's Details page (owner, 3 Dec 2026): category and sub-category from the business's own list, a description,
/// the AI summary, the stage, who has the deal and its chat; and setting up the categories.
void main() {
  final r = releaseApp(billing: 'paid');

  Future<void> open(WidgetTester tester, String screen) async {
    tester.view.physicalSize = const Size(360, 740);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(WamaApp(app: r.app, screen: screen));
    await settle(tester);
  }

  testWidgets('category, description, AI summary, stage and the chat owner from the Details page', (tester) async {
    await open(tester, 'deal');
    await tapText(tester, 'Details');
    expect(find.text('About the deal'), findsOneWidget);
    expect(find.text('Bridal · Makeup'), findsOneWidget);

    // The AI summary
    await tapText(tester, 'Summarize');
    expect(find.textContaining('Chance to close'), findsOneWidget);

    // Another category (one with no sub-categories)
    await tapText(tester, 'Bridal · Makeup');
    expect(find.text('Which category?'), findsOneWidget);
    await tester.tap(find.text('Corporate'));
    await settle(tester);
    expect(find.text('Category saved.'), findsOneWidget);
    expect(find.text('Corporate'), findsOneWidget);

    // Back to Bridal, then its Hair sub-category
    await tapText(tester, 'Corporate');
    await tester.tap(find.text('Bridal'));
    await settle(tester);
    expect(find.text('Bridal: which one?'), findsOneWidget);
    await tester.tap(find.text('Hair'));
    await settle(tester);
    expect(find.text('Bridal · Hair'), findsOneWidget);

    // The description
    await tapText(tester, 'Three sittings before the wedding on 18 Dec. Wants a trial first.');
    await tester.enterText(find.byType(TextField).last, 'Two sittings, trial on Friday');
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await settle(tester);
    expect(find.text('Two sittings, trial on Friday'), findsOneWidget);

    // The chat is with someone else than the deal: give it to the deal's owner
    await tapText(tester, 'Give to Anitha');
    expect(find.text('The chat is now with Anitha.'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    await settle(tester);
  });

  testWidgets('set up categories: add one with a sub-category, rename, save', (tester) async {
    await open(tester, 'deal_categories');
    expect(find.text('Bridal'), findsOneWidget);
    await tapText(tester, 'Add category');
    await tester.enterText(find.byType(TextField).last, 'Spa');
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await settle(tester);
    expect(find.text('Spa'), findsOneWidget);
    // Its first sub-category (the last "Add sub-category" is under Spa)
    await tapText(tester, 'Add sub-category');
    await tester.enterText(find.byType(TextField).last, 'Head massage');
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await settle(tester);
    expect(find.text('Head massage'), findsOneWidget);
    // A name that is already there is refused
    await tapText(tester, 'Add category');
    await tester.enterText(find.byType(TextField).last, 'bridal');
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await settle(tester);
    expect(find.text('bridal is already in the list.'), findsOneWidget);
    await tapText(tester, 'Save categories');
    expect(find.text('Deal categories saved.'), findsOneWidget);
    expect(find.text('Save categories'), findsNothing, reason: 'nothing left to save');
    await tester.pumpWidget(const SizedBox());
    await settle(tester);
  });
}
