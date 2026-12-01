import '../data/app_state.dart';

/// The bottom bar's tabs, by name, in order. Five at most (More always last): the business app's tabs, Chats, Deals
/// (Sales Pipeline add-on), Tickets (owner, 1 Dec 2026: "tickets also show below only bottom nav"), then Instagram.
/// What does not fit lives elsewhere: Tickets as a button on the WhatsApp screen, Instagram in More.
List<String> homeTabIds(AppState app) {
  final desk = app.frontDeskOn;
  final store = !desk && app.storeOn;
  // Who gets a place first when there is not room for all (Instagram keeps the place it had before Tickets came)
  final byNeed = [
    if (desk) ...['desk', 'bills'],
    if (store) 'store',
    'chats',
    if (app.pipelineOn) 'deals',
    if (app.instagramOn) 'instagram',
    if (app.whatsappOn) 'tickets',
  ].take(4).toSet();
  // Shown in this order: Tickets next to the chats it comes from
  const order = ['desk', 'bills', 'store', 'chats', 'tickets', 'deals', 'instagram'];
  return [...order.where(byNeed.contains), 'more'];
}

/// Tickets has its own tab in the bottom bar (else the WhatsApp screen shows a Tickets button).
bool ticketsTabOn(AppState app) => homeTabIds(app).contains('tickets');
