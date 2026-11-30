import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/pipeline_logic.dart';

/// The app's Sales Pipeline rules, the same as the website's (lib/pipeline/rules.ts).
void main() {
  // 30 Nov 2026, 10:00 am India time
  final now = DateTime.utc(2026, 11, 30, 4, 30);
  String ist(int y, int m, int d, int h, int min) => DateTime.utc(y, m, d, h, min).subtract(const Duration(hours: 5, minutes: 30)).toIso8601String();

  test('Follow-ups by India days', () {
    expect(followUpState(null, now), 'none');
    expect(followUpState(ist(2026, 11, 29, 18, 0), now), 'overdue');
    expect(followUpState(ist(2026, 11, 30, 8, 30), now), 'overdue', reason: 'earlier today by more than an hour');
    expect(followUpState(ist(2026, 11, 30, 9, 30), now), 'today');
    expect(followUpState(ist(2026, 11, 30, 23, 0), now), 'today');
    expect(followUpState(ist(2026, 12, 1, 0, 30), now), 'tomorrow', reason: 'just after midnight India time is tomorrow, not today in UTC');
    expect(followUpState(ist(2026, 12, 5, 10, 30), now), 'later');
    expect(followUpText(ist(2026, 12, 1, 10, 30), now), 'Tomorrow 10:30 am');
    expect(followUpText(ist(2026, 11, 28, 10, 30), now), 'Overdue · Sat, 28 Nov');
  });

  test('Quick follow-up times, as the website', () {
    expect(followUpPreset('tomorrow', now).toIso8601String(), DateTime.parse(ist(2026, 12, 1, 10, 30)).toIso8601String());
    expect(followUpPreset('week', now).toIso8601String(), DateTime.parse(ist(2026, 12, 7, 10, 30)).toIso8601String());
    expect(followUpPreset('today', now).toIso8601String(), DateTime.parse(ist(2026, 11, 30, 12, 0)).toIso8601String(), reason: 'two hours later, on the half hour');
    // Late in the evening: still today, never past 11:30 pm
    final late = DateTime.utc(2026, 11, 30, 17, 10); // 10:40 pm India time
    expect(followUpState(followUpPreset('today', late).toIso8601String(), late), 'today');
  });

  test('Who has a deal, and the filters', () {
    final team = [
      {'id': 'u1', 'full_name': 'Teja'},
      {'id': 'u2', 'full_name': 'Anitha'},
    ];
    expect(ownerName(team, 'u2'), 'Anitha');
    expect(ownerName(team, 'u1', me: 'u1'), 'You');
    expect(ownerName(team, null), 'No owner');
    expect(ownerName(team, 'gone'), 'Former teammate');
    final deals = [
      {'id': 'a', 'assigned_to': 'u1', 'status': 'active', 'next_follow_up_at': ist(2026, 11, 29, 10, 0)},
      {'id': 'b', 'assigned_to': 'u2', 'status': 'active', 'next_follow_up_at': ist(2026, 11, 30, 15, 0)},
      {'id': 'c', 'assigned_to': null, 'status': 'active', 'next_follow_up_at': null},
    ];
    expect(dealsOf(deals, '', 'u1').length, 3);
    expect(dealsOf(deals, 'me', 'u1').map((d) => d['id']), ['a']);
    expect(dealsOf(deals, 'none', 'u1').map((d) => d['id']), ['c']);
    expect(dealsOf(deals, 'u2', 'u1').map((d) => d['id']), ['b']);
    expect(dueCount(deals, [{'due_at': ist(2026, 11, 30, 18, 0), 'done_at': null}, {'due_at': ist(2026, 11, 30, 18, 0), 'done_at': 'x'}], now), 3);
  });

  test('Customer line and number', () {
    expect(dealCustomer({'contact': {'name': 'Arjun Motors', 'company': 'Arjun Motors'}}), 'Arjun Motors');
    expect(dealCustomer({'contact': {'name': 'Rahul', 'company': 'Mehta Exports'}}), 'Rahul · Mehta Exports');
    expect(dealCustomer({}), 'No customer');
    expect(dealPhone({'contact': {'phone': '+91 98765 43210'}}), '919876543210');
    expect(dealPhone({'contact': {'phone': '123'}}), null);
  });
}
