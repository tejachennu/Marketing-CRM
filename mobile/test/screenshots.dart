// Pictures of the sign-in, sign-up, welcome and delete-account screens, for a design check. Not part of the test run
// (no _test in the name). Text is drawn in Roboto (flutter test otherwise draws boxes for text with no font set).
//   SHOTS_DIR=/tmp/shots SHOTS_SIZES=360x780,320x640,360x740@1.3 SHOTS=welcome,signup flutter test test/screenshots.dart
// Sizes are width x height, "@1.3" = large phone text. SHOTS picks screens (all when empty).
// Screens behind a few taps (an order, the shop screens under Store settings) are in `flows`: the texts are tapped in
// order, like test/screen_check.dart. SHOTS_TALL=1 shoots the whole scrolling page (2400 px high).
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/app_state.dart';
import 'package:wama_mobile/data/demo_backend.dart';
import 'package:wama_mobile/data/local_store.dart';
import 'package:wama_mobile/screens/chats/tickets_screen.dart';
import 'package:wama_mobile/screens/pipeline/deal_categories_screen.dart';
import 'package:wama_mobile/screens/auth/login_screen.dart';
import 'package:wama_mobile/screens/auth/signup_screen.dart';
import 'package:wama_mobile/screens/more/delete_account_screen.dart';
import 'package:wama_mobile/screens/onboarding/onboarding_screen.dart';
import 'package:wama_mobile/screens/explainers/explainer_content.dart';
import 'package:wama_mobile/screens/explainers/explainer_player.dart';
import 'package:wama_mobile/screens/more/expenses_screen.dart';
import 'package:wama_mobile/data/demo_auto_messages.dart' as demo;
import 'package:wama_mobile/screens/front_desk/setup_templates.dart';
import 'package:wama_mobile/screens/more/billing_screen.dart';
import 'package:wama_mobile/main.dart' show HomeShell;
import 'package:wama_mobile/screens/chats/chat_screen.dart';
import 'package:wama_mobile/screens/chats/ticket_screen.dart';
import 'package:wama_mobile/screens/front_desk/attendance_screen.dart';
import 'package:wama_mobile/screens/store/new_order_screen.dart';
import 'package:wama_mobile/screens/store/online_payments.dart';
import 'package:wama_mobile/screens/store/shop_more.dart' show ShopReportsScreen, shopMessagesScreen;
import 'package:wama_mobile/screens/store/store_screen.dart';
import 'package:wama_mobile/screens/store/website_screen.dart';
import 'package:wama_mobile/screens/templates/auto_messages_screen.dart';
import 'package:wama_mobile/ui/theme.dart';
import 'package:wama_mobile/screens/pipeline/deal_screen.dart';
import 'package:wama_mobile/screens/pipeline/new_deal_screen.dart';
import 'package:wama_mobile/screens/pipeline/pipeline_screen.dart';
import 'package:wama_mobile/screens/more/team_members_screen.dart';


void main() {
  late AppState app;
  final out = Platform.environment['SHOTS_DIR'] ?? '/tmp/shots';
  setUpAll(() async {
    // Material icons, and Telugu / Hindi letters (Noto, from the system fonts) as fallbacks
    final fonts0 = '${Platform.environment['FLUTTER_ROOT'] ?? '/opt/flutter'}/bin/cache/artifacts/material_fonts';
    final icons = FontLoader('MaterialIcons')..addFont(Future.value(ByteData.sublistView(File('$fonts0/MaterialIcons-Regular.otf').readAsBytesSync())));
    await icons.load();
    for (final (family, files) in [
      ('NotoSansTelugu', ['NotoSansTelugu-Regular.ttf', 'NotoSansTelugu-Bold.ttf']),
      ('NotoSansDevanagari', ['NotoSansDevanagari-Regular.ttf', 'NotoSansDevanagari-Bold.ttf']),
    ]) {
      final loader = FontLoader(family);
      for (final f in files) {
        final file = File('/usr/share/fonts/truetype/noto/$f');
        if (file.existsSync()) loader.addFont(Future.value(ByteData.sublistView(file.readAsBytesSync())));
      }
      await loader.load();
    }
    // Text with no font family falls back to the test font: show it as Roboto, like a phone
    final fonts = fonts0;
    for (final family in ['Roboto', 'Ahem', 'FlutterTest']) {
      final roboto = FontLoader(family);
      for (final f in ['Roboto-Regular.ttf', 'Roboto-Medium.ttf', 'Roboto-Bold.ttf']) {
        roboto.addFont(Future.value(ByteData.sublistView(File('$fonts/$f').readAsBytesSync())));
      }
      await roboto.load();
    }
    final dir = await Directory.systemTemp.createTemp('wama_shots');
    final store = LocalStore();
    await store.open(path: dir.path);
    await store.clear();
    app = AppState(backend: DemoBackend(), store: store);
    await app.refreshAll();
    Directory(out).createSync(recursive: true);
  });

  final screens = <String, Widget Function()>{
    'welcome': () => const LoginScreen(),
    'signin': () => const LoginScreen(startOnSignIn: true),
    'signup': () => const SignupScreen(),
    'signup_code': () => const SignupScreen(demoCodeStep: true),
    'onb_desk': () => const OnboardingScreen(startPage: 1),
    'onb_shop': () => const OnboardingScreen(startPage: 2),
    'onb_pick': () => const OnboardingScreen(startPage: 3),
    'delete_account': () => const DeleteAccountScreen(),
    'expenses': () => const ExpensesScreen(),
    'expense_new': () => const ExpenseFormScreen(month: '2026-11'),
    'expense_kinds': () => const Scaffold(body: SafeArea(child: CategorySearchSheet(selected: 'rent', own: ['Tea and snacks', 'Cleaning']))),
    // Templates for the automatic messages: Front Desk, the shop, and editing a rejected one
    'auto_desk': () => const TemplatesSetup(),
    'auto_shop': () => shopMessagesScreen(),
    'auto_edit': () => AutoMessageEditor(
      path: '/api/salon/templates',
      languages: [for (final l in demo.autoLanguages) Map<String, dynamic>.from(l)],
      view: demo.autoView(demo.deskAutoDefs[2], {
        'name': 'appointment_reminder',
        'language': 'en',
        'fields': ['first_name', 'business', 'time'],
      }, [
        {
          'name': 'appointment_reminder',
          'language': 'en',
          'status': 'REJECTED',
          'rejected_reason': 'PROMOTIONAL',
          'category': 'UTILITY',
          'components': [
            {'type': 'BODY', 'text': 'Hi {{1}}, your appointment at {{2}} is today at {{3}}. Book your next visit now and get 10% off!'},
          ],
        },
      ]),
    ),
    'onb_videos': () => const OnboardingScreen(),
    'video_end': () => const ExplainerScreen(startId: 'grow', autoplay: false, showEnd: true),
    'video_end_te': () => const ExplainerScreen(startId: 'grow', autoplay: false, showEnd: true, lang: 'te'),
    'ig_comments': () => const ExplainerScreen(startId: 'instagram', autoplay: false, startScene: 0, holdAt: 0.9),
    'ig_chat': () => const ExplainerScreen(startId: 'instagram', autoplay: false, startScene: 1, holdAt: 0.9, lang: 'te'),
    'ig_booking': () => const ExplainerScreen(startId: 'instagram', autoplay: false, startScene: 2, holdAt: 0.9, lang: 'hi'),
    'web_store': () => const ExplainerScreen(startId: 'website', autoplay: false, startScene: 0, holdAt: 0.8),
    'web_desk': () => const ExplainerScreen(startId: 'website', autoplay: false, startScene: 1, holdAt: 0.8, lang: 'te'),
    'web_sources': () => const ExplainerScreen(startId: 'website', autoplay: false, startScene: 2, holdAt: 0.8),
    'web_sources_hi': () => const ExplainerScreen(startId: 'website', autoplay: false, startScene: 2, holdAt: 0.8, lang: 'hi'),
    // Every scene of every video, held at 85 %, in each language: video_<id>_<scene>_<lang>
    for (final ex in explainers)
      for (var i = 0; i < ex.scenes.length; i++)
        for (final (lang, _) in videoLanguages) 'video_${ex.id}_${i}_$lang': () => ExplainerScreen(startId: ex.id, startScene: i, holdAt: 0.85, lang: lang),
  };
  // E-commerce, billing and shop reports, and the screens behind a tap: name → (screen, texts to tap)
  final flows = <String, (Widget Function(), List<String>)>{
    // Tickets, the same for every business app: the list, one ticket, a solved one, raising one from a chat
    'tk_list': (() => const TicketsScreen(), const []),
    'tk_page': (() => const TicketScreen(ticket: {'id': 'tk1', 'conversation_id': 'conv-6', 'status': 'open', 'subject': 'Bill not received'}, canNext: true), const []),
    'tk_solve': (() => const TicketScreen(ticket: {'id': 'tk1', 'conversation_id': 'conv-6', 'status': 'open', 'subject': 'Bill not received'}, canNext: true), const ['Mark solved']),
    'tk_solved': (() => const TicketScreen(ticket: {'id': 'tk4', 'conversation_id': 'conv-0', 'status': 'resolved', 'subject': 'Refund for a cancelled booking'}, canNext: true), const []),
    'tk_raise': (() => ChatScreen(conversation: app.chatsOf('whatsapp').first), const ['Meera Joshi', 'Raise a ticket']),
    // Sales Pipeline (deals, follow-ups, the team, one deal, giving a deal with its chat)
    'deals_board': (() => const PipelineScreen(), const []),
    'deals_list': (() => const PipelineScreen(initialView: 1), const []),
    'deals_follow': (() => const PipelineScreen(initialView: 2), const []),
    'deals_team': (() => const PipelineScreen(initialView: 3), const []),
    'deals_give_out': (() => const PipelineScreen(initialView: 3), const ['Share']),
    'deals_person': (() => const PipelineScreen(initialView: 3), const ['Teja (you)']),
    'deal': (() => const DealScreen(dealId: 'd1'), const []),
    'deal_give': (() => const DealScreen(dealId: 'd1'), const ['Details', 'Move']),
    'deal_info': (() => const DealScreen(dealId: 'd1'), const ['Details']),
    'deal_cat': (() => const DealScreen(dealId: 'd1'), const ['Details', 'Bridal']),
    'deal_categories': (() => const DealCategoriesScreen(), const []),
    'deal_ai': (() => const DealScreen(dealId: 'd1'), const ['Details', 'Summarize']),
    'team_members': (() => const TeamMembersScreen(), const []),
    'team_person': (() => const TeamMembersScreen(), const ['Ravi']),
    'team_add': (() => const TeamMembersScreen(), const ['Add person']),
    'team_share': (() => const TeamMembersScreen(), const ['New WhatsApp chats']),
    'deal_new': (() => const NewDealScreen(), const []),
    'deals_tab': (() => const HomeShell(start: 'deals'), const []),
    'tickets': (() => const TicketsScreen(), const []),
    'tickets_solved': (() => const TicketsScreen(), const ['Solved 2']),
    'chats_tab': (() => const HomeShell(start: 'chats'), const []),
    'store': (() => const StoreScreen(), const []),
    'store_products': (() => const StoreScreen(initialTab: 1), const []),
    'store_flow': (() => const StoreScreen(initialTab: 2), const []),
    'store_settings': (() => const StoreScreen(initialTab: 3), const []),
    'store_website': (() => const WebsiteScreen(), const []),
    'store_payments': (() => const OnlinePaymentsScreen(), const []),
    'new_order': (() => const NewOrderScreen(currency: 'INR'), const []),
    'new_order_delivery': (() => const NewOrderScreen(currency: 'INR'), const ['Phone call', 'Delivery']),
    'order': (() => const StoreScreen(), const ['#ORD-241114-0007']),
    'order_paid': (() => const StoreScreen(), const ['#ORD-241112-0002']),
    'order_cod': (() => const StoreScreen(), const ['#ORD-241114-0006']),
    'product': (() => const StoreScreen(initialTab: 1), const ['Classic white linen shirt']),
    'product_edit': (() => const StoreScreen(initialTab: 1), const ['Classic white linen shirt', 'Edit']),
    'shop_reports': (() => const ShopReportsScreen(currency: 'INR'), const []),
    'shop_reviews': (() => const StoreScreen(initialTab: 3), const ['Customer reviews']),
    'shop_offers': (() => const StoreScreen(initialTab: 3), const ['Offers and points']),
    'shop_offer_new': (() => const StoreScreen(initialTab: 3), const ['Offers and points', 'New offer']),
    'shop_returns': (() => const StoreScreen(initialTab: 3), const ['Returns']),
    'shop_invoices': (() => const StoreScreen(initialTab: 3), const ['GST invoices']),
    'shop_delivery': (() => const StoreScreen(initialTab: 3), const ['Delivery partners']),
    'billing': (() => const BillingScreen(), const []),
    // Staff attendance: the day, marking someone on leave, Add leave, the month for everyone and for one person
    'attendance': (() => const AttendanceScreen(), const []),
    'attendance_marked': (() => const AttendanceScreen(), const ['Week off']),
    'attendance_leave': (() => const AttendanceScreen(), const ['Add leave', 'Anitha', 'Sick']),
    'attendance_month': (() => const AttendanceScreen(startOnMonth: true), const []),
    'attendance_person': (() => const AttendanceScreen(startOnMonth: true, person: 'st-ravi'), const []),
    'attendance_desk': (() => const HomeShell(), const []),
  };
  for (final e in flows.entries) {
    screens[e.key] = e.value.$1;
  }
  final tall = Platform.environment['SHOTS_TALL'] == '1';
  final only = (Platform.environment['SHOTS'] ?? '').split(',').where((s) => s.isNotEmpty).toSet();
  // SHOTS=video_ads picks every screen whose name starts with it
  final sizes = (Platform.environment['SHOTS_SIZES'] ?? '360x780').split(',');

  for (final entry in screens.entries) {
    if (only.isNotEmpty && !only.any((o) => entry.key == o || entry.key.startsWith('${o}_'))) continue;
    for (final size in sizes) {
      final parts = size.split('x');
      final w = double.parse(parts[0]);
      final h = tall ? 2400.0 : double.parse(parts[1].split('@').first);
      final scale = parts[1].contains('@') ? double.parse(parts[1].split('@')[1]) : 1.0;
      testWidgets('shot ${entry.key} $size', (tester) async {
        final problems = <String>[];
        final old = FlutterError.onError;
        FlutterError.onError = (d) => problems.add(d.exceptionAsString().split('\n').first);
        tester.view.physicalSize = Size(w * 2, h * 2);
        tester.view.devicePixelRatio = 2;
        tester.platformDispatcher.textScaleFactorTestValue = scale;
        addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
        addTearDown(tester.view.reset);
        final key = GlobalKey();
        await tester.pumpWidget(
          RepaintBoundary(
            key: key,
            child: AppScope(
              state: app,
              child: MaterialApp(debugShowCheckedModeBanner: false, theme: buildTheme(), home: entry.value(), builder: (context, child) => _Roboto(child: child!)),
            ),
          ),
        );
        Future<void> settle() async {
          for (var i = 0; i < 14; i++) {
            await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 60)));
            await tester.pump(const Duration(milliseconds: 120));
          }
        }

        await settle();
        for (final t in flows[entry.key]?.$2 ?? const <String>[]) {
          final starts = find.byWidgetPredicate((w) => w is Text && (w.data ?? '').startsWith(t));
          if (starts.evaluate().isEmpty) {
            problems.add('No "$t" on the screen');
            break;
          }
          await tester.ensureVisible(starts.last);
          await tester.pump();
          await tester.tap(starts.last, warnIfMissed: false);
          await settle();
        }
        await tester.runAsync(() async {
          final boundary = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
          final image = await boundary.toImage(pixelRatio: 2);
          final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
          File('$out/${entry.key}_$size.png').writeAsBytesSync(bytes!.buffer.asUint8List());
        });
        await tester.pumpWidget(const SizedBox());
        FlutterError.onError = old;
        expect(problems, isEmpty, reason: problems.toSet().join('\n'));
      });
    }
  }
}

/// Screenshots only: every text in Roboto (the test runner otherwise draws boxes for text with no font set).
class _Roboto extends StatelessWidget {
  const _Roboto({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    WidgetStateProperty<TextStyle?>? fix(WidgetStateProperty<TextStyle?>? p) => p == null ? null : WidgetStateProperty.resolveWith((s) => p.resolve(s)?.copyWith(fontFamily: 'Roboto'));
    return Theme(
      data: t.copyWith(
        textTheme: t.textTheme.apply(fontFamily: 'Roboto', fontFamilyFallback: const ['NotoSansTelugu', 'NotoSansDevanagari']),
        primaryTextTheme: t.primaryTextTheme.apply(fontFamily: 'Roboto'),
        filledButtonTheme: FilledButtonThemeData(style: t.filledButtonTheme.style?.copyWith(textStyle: fix(t.filledButtonTheme.style?.textStyle))),
        outlinedButtonTheme: OutlinedButtonThemeData(style: t.outlinedButtonTheme.style?.copyWith(textStyle: fix(t.outlinedButtonTheme.style?.textStyle))),
        textButtonTheme: TextButtonThemeData(style: t.textButtonTheme.style?.copyWith(textStyle: fix(t.textButtonTheme.style?.textStyle))),
        appBarTheme: t.appBarTheme.copyWith(titleTextStyle: t.appBarTheme.titleTextStyle?.copyWith(fontFamily: 'Roboto')),
        listTileTheme: t.listTileTheme.copyWith(
          titleTextStyle: t.listTileTheme.titleTextStyle?.copyWith(fontFamily: 'Roboto'),
          subtitleTextStyle: t.listTileTheme.subtitleTextStyle?.copyWith(fontFamily: 'Roboto'),
        ),
        chipTheme: t.chipTheme.copyWith(labelStyle: t.chipTheme.labelStyle?.copyWith(fontFamily: 'Roboto'), secondaryLabelStyle: t.chipTheme.secondaryLabelStyle?.copyWith(fontFamily: 'Roboto')),
        segmentedButtonTheme: SegmentedButtonThemeData(style: t.segmentedButtonTheme.style?.copyWith(textStyle: fix(t.segmentedButtonTheme.style?.textStyle))),
        inputDecorationTheme: t.inputDecorationTheme.copyWith(
          labelStyle: t.inputDecorationTheme.labelStyle?.copyWith(fontFamily: 'Roboto'),
          hintStyle: t.inputDecorationTheme.hintStyle?.copyWith(fontFamily: 'Roboto'),
        ),
      ),
      child: DefaultTextStyle.merge(style: const TextStyle(fontFamily: 'Roboto', fontFamilyFallback: ['NotoSansTelugu', 'NotoSansDevanagari']), child: child),
    );
  }
}
