/// Tickets, with the same rules as the website (lib/tickets/rules.ts; owner, 30 Nov 2026: "improve the tickets
/// flow"): why a ticket came, the lists, and the time line on each ticket ("Waiting 25 min", red after an hour).
/// A ticket's page also shows the customer from the business app in use (owner, 1 Dec 2026: "tickets for all 3
/// common"): next booking and last bill (Front Desk), latest order (E-commerce), open deal (Sales Pipeline).
library;

import 'package:intl/intl.dart';

import 'format.dart';

const ticketLateAfter = Duration(hours: 1);

const ticketReasonLabels = {
  'asked_person': 'Asked for a person',
  'not_answered': 'AI could not answer',
  'complaint': 'Complaint',
  'flow': 'From a flow',
  'ai_agent': 'AI agent',
  'manual': 'Raised by the team',
};

/// The lists of open tickets: (id the server reads, label).
const ticketViews = [
  ('all', 'All open'),
  ('waiting', 'Need a reply'),
  ('urgent', 'Urgent'),
  ('mine', 'Yours'),
  ('unassigned', 'No one has it'),
  ('not_answered', 'AI could not answer'),
];

/// "open" or "resolved"; the old assistant's "active" / "closed" read as the same.
bool ticketOpen(Map t) => !const ['resolved', 'closed', 'solved', 'done'].contains('${t['status'] ?? ''}'.trim().toLowerCase());

/// "just now", "5 min", "3 h", "1 day", "4 days".
String ticketAgo(Duration d) {
  final minutes = d.isNegative ? 0 : d.inMinutes;
  if (minutes < 1) return 'just now';
  if (minutes < 60) return '$minutes min';
  final hours = minutes ~/ 60;
  if (hours < 24) return '$hours h';
  final days = hours ~/ 24;
  return '$days day${days == 1 ? '' : 's'}';
}

/// The time line: "Waiting 25 min" (no reply from the team yet; late after an hour), "Replied 2 h ago", "Solved 1 day ago".
({String text, bool late}) ticketTiming(Map t, DateTime now) {
  DateTime? at(Object? v) => v == null ? null : DateTime.tryParse('$v');
  String since(String label, DateTime when) {
    final ago = ticketAgo(now.difference(when));
    return ago == 'just now' ? '$label just now' : '$label $ago ago';
  }

  if (!ticketOpen(t)) {
    final done = at(t['resolved_at']) ?? at(t['updated_at']) ?? at(t['created_at']);
    return (text: done == null ? 'Solved' : since('Solved', done), late: false);
  }
  final replied = at(t['first_reply_at']);
  if (replied != null) return (text: since('Replied', replied), late: false);
  final made = at(t['created_at']);
  if (made == null) return (text: 'Waiting for a reply', late: false);
  final wait = now.difference(made);
  final ago = ticketAgo(wait);
  return (text: ago == 'just now' ? 'Waiting, just came in' : 'Waiting $ago', late: wait > ticketLateAfter);
}

/// The customer's name, else their number, else a plain word.
String ticketCustomer(Map t) {
  final c = (t['contacts'] as Map?) ?? const {};
  final name = [c['first_name'], c['last_name']].where((x) => '${x ?? ''}'.trim().isNotEmpty).join(' ').trim();
  if (name.isNotEmpty) return name;
  final phone = '${c['phone_number'] ?? ''}';
  if (phone.startsWith('ig:')) return 'Instagram customer';
  final digits = phone.replaceAll(RegExp(r'\D'), '');
  return digits.isEmpty ? 'A customer' : '+$digits';
}

bool ticketOnInstagram(Map t) => t['channel'] == 'instagram' || '${(t['contacts'] as Map?)?['phone_number'] ?? ''}'.startsWith('ig:');

/// Anyone who can change tickets may take one nobody has.
bool canTakeTicket(Map t) => ticketOpen(t) && t['assigned_to'] == null;

/// One line about the customer on a ticket's page: a booking, a bill, an order or a deal.
class TicketFact {
  const TicketFact({required this.kind, required this.label, required this.title, required this.line, this.id, this.alert = false});

  /// booking, bill, order or deal
  final String kind;
  final String label, title, line;
  final String? id;

  /// Needs attention (a bill not paid yet, an order waiting for payment)
  final bool alert;
}

/// "Today 4:30 pm", "Tomorrow 10:30 am", "Tue, 2 Dec 4:30 pm" (India time).
String ticketWhen(String? iso, DateTime now) {
  final at = DateTime.tryParse(iso ?? '');
  if (at == null) return '';
  final ist = toIst(at), today = toIst(now);
  final days = DateTime.utc(ist.year, ist.month, ist.day).difference(DateTime.utc(today.year, today.month, today.day)).inDays;
  final time = DateFormat('h:mm a').format(ist).toLowerCase();
  if (days == 0) return 'Today $time';
  if (days == 1) return 'Tomorrow $time';
  if (days == -1) return 'Yesterday $time';
  return '${DateFormat('EEE, d MMM').format(ist)} $time';
}

/// "28 Nov" (India time).
String _day(String? iso) {
  final at = DateTime.tryParse(iso ?? '');
  return at == null ? '' : DateFormat('d MMM').format(toIst(at));
}

const _orderWords = {
  'cart_submitted': 'Cart received',
  'awaiting_address': 'Waiting for the address',
  'payment_pending': 'Waiting for payment',
  'paid': 'Paid, to ship',
  'cod_confirmed': 'Cash on delivery, to ship',
  'shipped': 'Shipped',
  'delivered': 'Delivered',
  'canceled': 'Cancelled',
  'cancelled': 'Cancelled',
};

String _words(String raw) {
  final text = raw.replaceAll('_', ' ').trim();
  return text.isEmpty ? '' : text[0].toUpperCase() + text.substring(1);
}

/// What the server sent about the customer (`customer` on `GET /api/tickets?view=one`), as lines to show, in the order
/// the business apps work: booking, bill, order, deal. Nothing for parts the server left out.
List<TicketFact> ticketFacts(Map? customer, DateTime now) {
  if (customer == null) return const [];
  final facts = <TicketFact>[];
  final booking = customer['booking'] as Map?;
  if (booking != null) {
    final services = [for (final s in (booking['services'] as List? ?? const [])) '$s'];
    facts.add(
      TicketFact(
        kind: 'booking',
        label: 'Next booking',
        title: ticketWhen('${booking['startsAt']}', now),
        line: [if (services.isNotEmpty) services.join(', '), if ('${booking['status']}' == 'requested') 'Waiting for your OK'].join(' · '),
        id: '${booking['id']}',
      ),
    );
  }
  final bill = customer['bill'] as Map?;
  if (bill != null) {
    final paid = '${bill['status']}' == 'paid';
    facts.add(
      TicketFact(
        kind: 'bill',
        label: 'Last bill',
        title: '${formatRupees(bill['total'])} · ${paid ? 'Paid' : 'Not paid'}',
        line: ['${bill['number'] ?? ''}'.trim(), _day('${bill['createdAt']}')].where((x) => x.isNotEmpty).join(' · '),
        id: '${bill['id']}',
        alert: !paid,
      ),
    );
  }
  final order = customer['order'] as Map?;
  if (order != null) {
    final status = '${order['status'] ?? ''}';
    final payment = '${order['paymentStatus'] ?? ''}';
    final unpaid = status == 'payment_pending' || (payment == 'failed');
    facts.add(
      TicketFact(
        kind: 'order',
        label: 'Latest order',
        title: '${formatRupees(order['total'])} · ${_orderWords[status] ?? _words(status)}',
        line: ['${order['number'] ?? ''}'.trim(), _day('${order['createdAt']}')].where((x) => x.isNotEmpty).join(' · '),
        id: '${order['id']}',
        alert: unpaid,
      ),
    );
  }
  final deal = customer['deal'] as Map?;
  if (deal != null) {
    final value = deal['value'] == null ? '' : formatRupees(deal['value']);
    final when = ticketWhen('${deal['followUpAt']}', now);
    // "Follow-up tomorrow 10:30 am", "Follow-up Fri, 4 Dec 10:30 am"
    final follow = when.isEmpty ? '' : 'Follow-up ${RegExp(r'^(Today|Tomorrow|Yesterday) ').hasMatch(when) ? when[0].toLowerCase() + when.substring(1) : when}';
    facts.add(
      TicketFact(
        kind: 'deal',
        label: 'Open deal',
        title: ['${deal['title'] ?? 'Deal'}', value].where((x) => x.isNotEmpty).join(' · '),
        line: ['${deal['stage'] ?? ''}'.trim(), follow].where((x) => x.isNotEmpty).join(' · '),
        id: '${deal['id']}',
        alert: follow.isNotEmpty && DateTime.tryParse('${deal['followUpAt']}')?.isBefore(now.subtract(const Duration(hours: 1))) == true,
      ),
    );
  }
  return facts;
}

/// The business apps in use, from the same answer (an older server sends none).
Set<String> ticketConnectors(Map? customer) => {for (final c in (customer?['connectors'] as List? ?? const [])) '$c'};

/// After solving one: the next open ticket in the list (the one below it, else the first other one), or null.
Map<String, dynamic>? nextTicket(List<Map<String, dynamic>> list, Object? doneId) {
  final open = [
    for (final t in list)
      if (ticketOpen(t)) t,
  ];
  final at = list.indexWhere((t) => t['id'] == doneId);
  for (var i = at + 1; i < list.length; i++) {
    if (ticketOpen(list[i]) && list[i]['id'] != doneId) return list[i];
  }
  for (final t in open) {
    if (t['id'] != doneId) return t;
  }
  return null;
}

/// May the team still send a free message: the customer wrote within the window (24 hours on WhatsApp; Instagram's
/// window comes from the server). `messages` oldest first.
bool ticketWindowOpen(List<Map<String, dynamic>> messages, DateTime now, {int hours = 24}) {
  for (final m in messages.reversed) {
    if (m['sender_type'] != 'contact') continue;
    final at = DateTime.tryParse('${m['created_at']}');
    return at != null && now.difference(at).inMinutes < hours * 60;
  }
  return false;
}

/// A subject for a ticket the team raises from a chat: what the customer last wrote, cut to a line.
String ticketSubjectFrom(List<Map<String, dynamic>> messages) {
  for (final m in messages.reversed) {
    if (m['sender_type'] != 'contact') continue;
    final text = '${m['body'] ?? ''}'.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (text.isEmpty || text == '[Media Attachment]') continue;
    return text.length > 80 ? '${text.substring(0, 77).trimRight()}…' : text;
  }
  return '';
}
