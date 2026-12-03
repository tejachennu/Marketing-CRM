import 'package:intl/intl.dart';

import 'format.dart';

/// Sales Pipeline rules for the app, the same as the website's (lib/pipeline/rules.ts, extras-rules.ts): follow-ups by
/// India days, the quick follow-up times, labels, and who has a deal (owner, 30 Nov 2026: "mobile app lo kuda sales
/// pipeline manchi strong ga vundali in the sense of team members chat assigning").

const dealPriorities = ['high', 'medium', 'low'];
const priorityLabels = {'high': 'Hot', 'medium': 'Warm', 'low': 'Cold'};
const statusLabels = {'active': 'Open', 'won': 'Won', 'lost': 'Lost', 'on_hold': 'On hold'};
const lostReasons = ['Price too high', 'Went with a competitor', 'No budget', 'Bad timing', 'No response', 'Not what they needed', 'Other'];
const activityKinds = [('note', 'Note'), ('call', 'Call'), ('whatsapp', 'WhatsApp'), ('meeting', 'Meeting')];
const activityLabels = {
  'note': 'Note', 'call': 'Call', 'whatsapp': 'WhatsApp', 'meeting': 'Meeting', 'email': 'Email', 'creation': 'Created', 'stage_change': 'Stage',
  'status_change': 'Status', 'follow_up': 'Follow-up', 'assignment': 'Owner', 'ai_summary': 'AI summary', 'products': 'Products', 'quote': 'Quote', 'task': 'Task',
};
const taskKinds = [('call', 'Call'), ('whatsapp', 'WhatsApp'), ('meeting', 'Meeting'), ('email', 'Email'), ('todo', 'To do')];
const followPresets = [('today', 'Later today'), ('tomorrow', 'Tomorrow'), ('3days', 'In 3 days'), ('week', 'Next week')];

/// Where a follow-up (or a task's time) stands, by India days: overdue, today, tomorrow, later or none. Earlier today
/// by more than an hour counts as overdue.
String followUpState(String? iso, DateTime now) {
  final at = DateTime.tryParse(iso ?? '');
  if (at == null) return 'none';
  final today = istDateOf(now);
  final day = istDateOf(at);
  if (day.compareTo(today) < 0) return 'overdue';
  if (day == today) return at.isBefore(now.subtract(const Duration(hours: 1))) ? 'overdue' : 'today';
  final tomorrow = istDateOf(now.add(const Duration(days: 1)));
  return day == tomorrow ? 'tomorrow' : 'later';
}

/// "Overdue · Sat, 28 Nov", "Today 4:30 pm", "Tomorrow 10:30 am", "Mon, 7 Dec 10:30 am"; "" when none.
String followUpText(String? iso, DateTime now) {
  final at = DateTime.tryParse(iso ?? '');
  if (at == null) return '';
  final ist = toIst(at);
  final time = DateFormat('h:mm a').format(ist).toLowerCase();
  return switch (followUpState(iso, now)) {
    'overdue' => istDateOf(at) == istDateOf(now) ? 'Overdue · $time' : 'Overdue · ${DateFormat('EEE, d MMM').format(ist)}',
    'today' => 'Today $time',
    'tomorrow' => 'Tomorrow $time',
    _ => '${DateFormat('EEE, d MMM').format(ist)} $time',
  };
}

/// The quick follow-up times, as the website's: later today = in two hours, on the half hour, never past 11:30 pm
/// India time and at least 15 minutes away; the others at 10:30 am India time on that day.
DateTime followUpPreset(String id, DateTime now) {
  final istToday = toIst(now);
  final day = DateTime.utc(istToday.year, istToday.month, istToday.day);
  if (id == 'today') {
    final halfHour = const Duration(minutes: 30).inMilliseconds;
    final soon = now.add(const Duration(hours: 2)).millisecondsSinceEpoch;
    final rounded = DateTime.fromMillisecondsSinceEpoch(((soon + halfHour - 1) ~/ halfHour) * halfHour, isUtc: true);
    final last = fromIst(day, 23, 30);
    final earliest = now.toUtc().add(const Duration(minutes: 15));
    final pick = rounded.isAfter(last) ? last : rounded;
    return pick.isBefore(earliest) ? earliest : pick;
  }
  final days = switch (id) { 'tomorrow' => 1, '3days' => 3, _ => 7 };
  return fromIst(day.add(Duration(days: days)), 10, 30);
}

/// "Mehta Exports · Rahul": the customer, and their company when it says something new.
String dealCustomer(Map deal) {
  final contact = deal['contact'];
  final name = '${contact is Map ? contact['name'] ?? '' : ''}'.trim();
  final company = '${contact is Map ? contact['company'] ?? '' : ''}'.trim();
  final parts = [name, if (company.isNotEmpty && company.toLowerCase() != name.toLowerCase()) company].where((p) => p.isNotEmpty).toList();
  return parts.isEmpty ? 'No customer' : parts.join(' · ');
}

/// The customer's number for Call / WhatsApp: digits only, or null.
String? dealPhone(Map deal) {
  final contact = deal['contact'];
  if (contact is! Map) return null;
  final raw = '${contact['whatsapp'] ?? contact['phone'] ?? ''}';
  // An Instagram customer ("ig:<id>") has no phone number to call or WhatsApp
  if (raw.startsWith('ig:')) return null;
  final digits = raw.replaceAll(RegExp(r'\D'), '');
  return digits.length >= 10 ? digits : null;
}

num dealValue(Map deal) => deal['value'] is num ? deal['value'] as num : num.tryParse('${deal['value'] ?? ''}') ?? 0;

/// "You", a teammate's name, "No owner" or "Former teammate".
String ownerName(List<Map<String, dynamic>> team, Object? id, {String? me}) {
  if (id == null || '$id'.isEmpty) return 'No owner';
  if (me != null && '$id' == me) return 'You';
  for (final m in team) {
    if ('${m['id']}' == '$id') return '${m['full_name'] ?? m['name'] ?? m['email'] ?? 'Teammate'}';
  }
  return 'Former teammate';
}

/// The stages in their order.
List<Map<String, dynamic>> orderedStages(List<Map<String, dynamic>> stages) =>
    [...stages]..sort((a, b) => ((a['position'] as num?) ?? 0).compareTo((b['position'] as num?) ?? 0));

/// A stage's deals: the soonest follow-up first, then the biggest.
List<Map<String, dynamic>> dealsInStage(List<Map<String, dynamic>> deals, String? stageId) {
  final list = deals.where((d) => d['pipeline_stage_id'] == stageId).toList();
  list.sort((a, b) {
    final fa = '${a['next_follow_up_at'] ?? '~'}';
    final fb = '${b['next_follow_up_at'] ?? '~'}';
    final byTime = fa.compareTo(fb);
    return byTime != 0 ? byTime : dealValue(b).compareTo(dealValue(a));
  });
  return list;
}

/// Deals the owner filter keeps: '' everyone, 'me', 'none' (no owner) or a teammate's id.
List<Map<String, dynamic>> dealsOf(List<Map<String, dynamic>> deals, String owner, String? me) => switch (owner) {
  '' => deals,
  'me' => deals.where((d) => d['assigned_to'] != null && '${d['assigned_to']}' == me).toList(),
  'none' => deals.where((d) => d['assigned_to'] == null).toList(),
  _ => deals.where((d) => '${d['assigned_to']}' == owner).toList(),
};

/// Open deals whose follow-up is overdue or today, plus open tasks due by today: the Deals tab's badge.
int dueCount(List<Map<String, dynamic>> deals, List<Map<String, dynamic>> tasks, DateTime now) {
  var n = 0;
  for (final d in deals) {
    if (d['status'] == 'active' && const ['overdue', 'today'].contains(followUpState(d['next_follow_up_at'] as String?, now))) n++;
  }
  for (final t in tasks) {
    if (t['done_at'] == null && const ['overdue', 'today'].contains(followUpState(t['due_at'] as String?, now))) n++;
  }
  return n;
}

/// A money amount for the deal screens: "₹1,50,000", or short "₹1.5L".
String dealMoney(Object? value, {bool short = false}) {
  final n = value is num ? value : num.tryParse('${value ?? ''}');
  if (n == null) return '—';
  return short ? shortRupees(n) : formatRupees(n);
}

/// A quote's state in words: Accepted, Declined, Withdrawn, Expired (past its valid-till day, India time), Opened by the
/// customer, or Waiting for answer.
String quoteState(Map quote, DateTime now) {
  final status = '${quote['status'] ?? ''}';
  if (status == 'accepted') return 'Accepted';
  if (status == 'declined') return 'Declined';
  if (status == 'cancelled' || status == 'canceled') return 'Withdrawn';
  final until = '${quote['valid_until'] ?? ''}';
  if (until.length >= 10 && until.substring(0, 10).compareTo(istDateOf(now)) < 0) return 'Expired';
  return quote['viewed_at'] != null ? 'Opened by the customer' : 'Waiting for answer';
}

/// The board's newest open deals plus those due (today or late) that are older than them, each deal once.
List<Map<String, dynamic>> mergeDeals(List? newest, List? due) {
  final out = <Map<String, dynamic>>[];
  final seen = <String>{};
  for (final d in [...?newest, ...?due]) {
    if (d is! Map) continue;
    final deal = Map<String, dynamic>.from(d);
    if (seen.add('${deal['id']}')) out.add(deal);
  }
  return out;
}

// ── Deal categories (owner, 3 Dec 2026; the website's lib/pipeline/categories.ts) ──

/// The business's categories, each `{id, name, subs: [{id, name}]}`, from `/api/pipeline/settings`.
List<Map<String, dynamic>> readCategories(Object? raw) => [
  for (final c in (raw is List ? raw : const []))
    if (c is Map && '${c['id'] ?? ''}'.isNotEmpty && '${c['name'] ?? ''}'.trim().isNotEmpty)
      {
        'id': '${c['id']}',
        'name': '${c['name']}'.trim(),
        'subs': [
          for (final s in (c['subs'] is List ? c['subs'] as List : const []))
            if (s is Map && '${s['id'] ?? ''}'.isNotEmpty && '${s['name'] ?? ''}'.trim().isNotEmpty) {'id': '${s['id']}', 'name': '${s['name']}'.trim()},
        ],
      },
];

/// "Bridal · Makeup", "Bridal", "" (no category), or "Removed category".
String categoryLabel(List<Map<String, dynamic>> categories, Object? categoryId, [Object? subId]) {
  if (categoryId == null || '$categoryId'.isEmpty) return '';
  final cat = categories.where((c) => c['id'] == '$categoryId').firstOrNull;
  if (cat == null) return 'Removed category';
  final sub = subId == null ? null : (cat['subs'] as List).cast<Map>().where((s) => s['id'] == '$subId').firstOrNull;
  return sub == null ? '${cat['name']}' : '${cat['name']} · ${sub['name']}';
}

/// The customer came from Instagram (their contact is an Instagram account, `ig:<id>`).
bool dealFromInstagram(Map deal) {
  final contact = deal['contact'];
  return contact is Map && '${contact['phone'] ?? ''}'.startsWith('ig:');
}
