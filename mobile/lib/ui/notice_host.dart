import 'dart:async';

import 'package:flutter/material.dart';

import '../data/app_state.dart';
import '../data/notifier.dart';
import '../screens/chats/chat_screen.dart';
import '../screens/chats/tickets_screen.dart';
import '../screens/front_desk/front_desk_screen.dart';
import '../screens/front_desk/reviews_team.dart';
import '../screens/instagram/instagram_screen.dart';
import '../screens/pipeline/pipeline_screen.dart';
import '../screens/store/store_screen.dart';

final navigatorKey = GlobalKey<NavigatorState>();

/// Opens what a notification is about: the chat, or the Front Desk with the booking requests.
void openNotice(AppState app, String payload, {bool waited = false}) {
  // Signed out (an old notification from before): nothing of it to open
  // Paused (trial or plan ended): only the plan screen shows, never a customer's chat over it
  if (!app.signedIn || app.paused) return;
  final nav = navigatorKey.currentState;
  if (nav == null) {
    // The notification opened the app and its screens are not up yet: open it once they are
    if (!waited) WidgetsBinding.instance.addPostFrameCallback((_) => openNotice(app, payload, waited: true));
    return;
  }
  if (payload.startsWith('chat:')) {
    final id = payload.substring(5);
    // Already on screen: nothing to open (a second copy would stack on top)
    if (app.openChatId == id) return;
    final conv = app.findChat(id);
    if (conv != null) {
      nav.push(MaterialPageRoute(builder: (_) => ChatScreen(conversation: Map<String, dynamic>.from(conv))));
    } else {
      // Not loaded yet (the app was just opened by the notification): bring the chats up to date, then open it;
      // an older chat that is not among the newest is fetched by itself
      unawaited(() async {
        await app.syncNow();
        var fresh = app.findChat(id);
        if (fresh == null) {
          try {
            final data = await app.backend.get('/api/conversations', {'organizationId': app.orgId, 'id': id});
            final list = data['conversations'] as List? ?? const [];
            if (list.isNotEmpty) fresh = Map<String, dynamic>.from(list.first as Map);
          } catch (_) {}
        }
        if (fresh != null && app.openChatId != id) navigatorKey.currentState?.push(MaterialPageRoute(builder: (_) => ChatScreen(conversation: Map<String, dynamic>.from(fresh!))));
      }());
    }
  } else if (payload == 'bookings' && app.frontDeskOn) {
    nav.push(MaterialPageRoute(builder: (_) => const FrontDeskScreen(initialTab: 1)));
  } else if (payload == 'tickets' && app.whatsappOn) {
    nav.push(MaterialPageRoute(builder: (_) => const TicketsScreen()));
  } else if (payload == 'orders' && app.storeOn) {
    nav.push(MaterialPageRoute(builder: (_) => const StoreScreen()));
  } else if (payload == 'reviews' && app.frontDeskOn && app.allowed('desk_team')) {
    // Reviews is a managers' screen (low-review alerts go to staff too: they just open the app)
    nav.push(MaterialPageRoute(builder: (_) => const ReviewsScreen()));
  } else if (payload == 'instagram') {
    // A new comment on a post: the Comments tab
    nav.push(MaterialPageRoute(builder: (_) => const InstagramScreen(initialTab: 1)));
  } else if (payload == 'deals' && app.pipelineOn) {
    // A deal given to you, a quote answered: the Deals screen, your follow-ups first
    nav.push(MaterialPageRoute(builder: (_) => const PipelineScreen(initialView: 2)));
  }
}

/// Opens the right screen when a phone notification is tapped, and tells the notifier when the app
/// is in the background. Notifications are the phone's own pop-ups (notifier.dart); nothing is shown
/// inside the app.
class NoticeHost extends StatefulWidget {
  const NoticeHost({super.key, required this.app, required this.child});
  final AppState app;
  final Widget child;
  @override
  State<NoticeHost> createState() => _NoticeHostState();
}

class _NoticeHostState extends State<NoticeHost> with WidgetsBindingObserver {
  late final StreamSubscription<String> _taps;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _taps = Notifier.instance.taps.listen((payload) => openNotice(widget.app, payload));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    Notifier.instance.inForeground = state == AppLifecycleState.resumed;
    // Back from a call, WhatsApp or a payment page: send what waits; the lists only if the last refresh is old
    if (state == AppLifecycleState.resumed) unawaited(widget.app.resumeSync());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _taps.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
