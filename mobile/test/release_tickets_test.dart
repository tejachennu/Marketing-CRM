import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/tickets_logic.dart';
import 'package:wama_mobile/main.dart';

import 'release_helpers.dart';

/// Tickets, the same for every business app (owner, 1 Dec 2026: "tickets for all 3 common, build it in the mobile
/// app"): a ticket's page with the customer from Front Desk / the pipeline, a reply, Mark solved, the next ticket, and
/// raising a ticket from a chat.
void main() {
  final r = releaseApp();

  // The page scrolls (the reply box at the bottom has its own scroll area, so not the last one)
  Future<Finder> down(WidgetTester tester, Finder finder) async {
    await tester.scrollUntilVisible(finder, 200, scrollable: find.byType(Scrollable).first);
    await settle(tester);
    return finder;
  }

  Future<void> open(WidgetTester tester, String screen) async {
    tester.view.physicalSize = const Size(360, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(WamaApp(app: r.app, screen: screen));
    await settle(tester);
  }

  testWidgets('a ticket: the customer, a reply, solved with a note, the next one; raising one from a chat', (tester) async {
    await open(tester, 'tickets');
    await tapText(tester, 'Bill not received');

    // What they need, who has it, the customer from Front Desk and the pipeline, the chat
    expect(find.text('Divya Menon'), findsWidgets);
    expect(find.text('You have it'), findsOneWidget);
    expect(find.text('About Divya'), findsOneWidget);
    expect(find.text('Next booking'), findsOneWidget);
    expect(find.text('Last bill'), findsOneWidget);
    expect(find.text('₹1,180 · Not paid'), findsOneWidget);
    expect(await down(tester, find.text('Open deal')), findsOneWidget);
    expect(await down(tester, find.text('But I did not get my bill on WhatsApp. Please send my bill again')), findsOneWidget);

    // A reply inside the 24-hour window
    await tester.enterText(find.byType(TextField), 'Sending your bill again now');
    await tester.tap(find.byTooltip('Send'));
    await settle(tester);
    expect(r.backend.debugMessages('conv-6').last['body'], 'Sending your bill again now');
    expect(await down(tester, find.text('Sending your bill again now')), findsOneWidget);

    // Mark solved with a note
    await tester.tap(find.widgetWithText(FilledButton, 'Mark solved'));
    await settle(tester);
    await tester.enterText(find.byType(TextField).last, 'Sent the bill again');
    await tester.tap(find.widgetWithText(FilledButton, 'Mark solved').last);
    await settle(tester);
    expect(r.backend.debugTicket('tk1')?['status'], 'resolved');
    expect(r.backend.debugTicket('tk1')?['resolution_note'], 'Sent the bill again');
    await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
    await settle(tester);
    expect(find.text('Solved by you'), findsOneWidget);
    expect(find.text('Sent the bill again'), findsOneWidget);

    // On to the next open ticket
    await tester.tap(find.text('Next ticket'));
    await settle(tester);
    expect(find.text('Wants to move her colour appointment'), findsOneWidget);
    expect(find.text('Kavya Iyer'), findsWidgets);

    // Raise a ticket from a chat (in the same test: a save the phone starts in one test can hold up the next one).
    // The preview opens the newest chat; it has no open ticket now.
    final chat = r.app.chatsOf('whatsapp').first;
    final name = '${chat['contact']['first_name']} ${chat['contact']['last_name']}';
    await tester.pumpWidget(const SizedBox());
    await settle(tester);
    await open(tester, 'chat');
    await tester.tap(find.text(name).first);
    await settle(tester);
    await tester.tap(find.text('Raise a ticket'));
    await settle(tester);
    // What the customer last wrote is the starting point
    expect(find.widgetWithText(TextField, ticketSubjectFrom(r.backend.debugMessages(chat['id']))), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, 'Wants this hairstyle, check with Anitha');
    await tester.tap(find.byType(Switch).last);
    await tester.tap(find.text('Raise ticket'));
    await settle(tester);
    expect(find.text('Ticket raised. It is in Tickets.'), findsOneWidget);
    expect(find.text('Open ticket: Wants this hairstyle, check with Anitha'), findsOneWidget);
    final made = r.backend.debugTicket(r.app.cached('tickets')?['tickets']?.first?['id']);
    expect(made?['priority'], 'urgent');
    expect(made?['conversation_id'], chat['id']);

    // The ticket bar opens the ticket's page
    await tester.tap(find.text('Open ticket: Wants this hairstyle, check with Anitha'));
    await settle(tester);
    expect(find.text('Raised by the team'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await settle(tester);
  });
}
