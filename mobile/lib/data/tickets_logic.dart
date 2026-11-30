/// Tickets, with the same rules as the website (lib/tickets/rules.ts; owner, 30 Nov 2026: "improve the tickets
/// flow"): why a ticket came, the lists, and the time line on each ticket ("Waiting 25 min", red after an hour).
library;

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
