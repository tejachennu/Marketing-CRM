import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/main.dart';
import 'package:wama_mobile/ui/home_tabs.dart';

import 'release_helpers.dart';

/// Team → assign chats (owner, 29 Nov 2026): a manager gives a chat to a teammate from the chat's top bar.
void main() {
  final r = releaseApp();

  testWidgets('owner gives a chat to a teammate and takes it back (360 × 700)', (tester) async {
    tester.view.physicalSize = const Size(360, 700);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final chat = r.app.chatsOf('whatsapp').first;
    await tester.pumpWidget(WamaApp(app: r.app, screen: 'chat'));
    await settle(tester);

    await tester.tap(find.byTooltip('Give this chat to a teammate'));
    await settle(tester);
    expect(find.text('Who handles this chat?'), findsOneWidget);
    await tester.tap(find.text('Anitha'));
    await settle(tester);
    expect(find.text('This chat is now with Anitha.'), findsOneWidget);
    expect(r.backend.debugChat(chat['id'])?['assigned_to'], 'u2');

    await tester.tap(find.byTooltip('Give this chat to a teammate'));
    await settle(tester);
    await tester.tap(find.text('Nobody (unassigned)'));
    await settle(tester);
    expect(find.text('Nobody handles this chat now.'), findsOneWidget);
    expect(r.backend.debugChat(chat['id'])?['assigned_to'], isNull);
    await tester.pumpWidget(const SizedBox());
    await settle(tester);
  });

  testWidgets('Tickets: its own bottom tab when there is room, else a button on WhatsApp (320 wide)', (tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final ids = homeTabIds(r.app);
    expect(ids.length, lessThanOrEqualTo(5));
    expect(ids.last, 'more');
    await tester.pumpWidget(WamaApp(app: r.app, screen: 'chats'));
    await settle(tester);
    final tab = find.descendant(of: find.byType(NavigationBar), matching: find.text('Tickets'));
    final button = find.widgetWithText(TextButton, 'Tickets');
    if (ticketsTabOn(r.app)) {
      expect(button, findsNothing);
      await tester.tap(tab);
    } else {
      // This demo business has Front Desk and Deals: the bar is full, so Tickets sits at the top of WhatsApp
      expect(tab, findsNothing);
      expect(tester.getRect(button).right, lessThanOrEqualTo(320));
      await tester.tap(button);
    }
    await settle(tester);
    expect(find.text('Solved'), findsWidgets);
    expect(find.textContaining('open ticket'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await settle(tester);
  });
}
