import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/tickets_logic.dart';

// Tickets in the app follow the website's rules (lib/tickets/rules.ts).
void main() {
  final now = DateTime.parse('2026-11-30T12:00:00Z');
  String ago(Duration d) => now.subtract(d).toIso8601String();

  test('Old status words read as open / solved', () {
    expect(ticketOpen({'status': 'active'}), isTrue);
    expect(ticketOpen({'status': 'open'}), isTrue);
    expect(ticketOpen({'status': 'closed'}), isFalse);
    expect(ticketOpen({'status': 'resolved'}), isFalse);
  });

  test('Timing: waiting (late after an hour), replied, solved', () {
    expect(ticketTiming({'status': 'open', 'created_at': ago(const Duration(seconds: 20))}, now), (text: 'Waiting, just came in', late: false));
    expect(ticketTiming({'status': 'open', 'created_at': ago(const Duration(minutes: 25))}, now), (text: 'Waiting 25 min', late: false));
    expect(ticketTiming({'status': 'open', 'created_at': ago(const Duration(hours: 3))}, now), (text: 'Waiting 3 h', late: true));
    expect(ticketTiming({'status': 'open', 'created_at': ago(const Duration(hours: 30))}, now), (text: 'Waiting 1 day', late: true));
    expect(ticketTiming({'status': 'open', 'created_at': ago(const Duration(hours: 5)), 'first_reply_at': ago(const Duration(hours: 2))}, now), (text: 'Replied 2 h ago', late: false));
    expect(ticketTiming({'status': 'resolved', 'created_at': ago(const Duration(days: 9)), 'resolved_at': ago(const Duration(days: 3))}, now), (text: 'Solved 3 days ago', late: false));
  });

  test('Customer, Instagram, taking one', () {
    expect(ticketCustomer({'contacts': {'first_name': 'Asha', 'last_name': 'Rao'}}), 'Asha Rao');
    expect(ticketCustomer({'contacts': {'phone_number': '919876543210'}}), '+919876543210');
    expect(ticketCustomer({'contacts': {'phone_number': 'ig:1789'}}), 'Instagram customer');
    expect(ticketCustomer({}), 'A customer');
    expect(ticketOnInstagram({'channel': 'instagram'}), isTrue);
    expect(ticketOnInstagram({'contacts': {'phone_number': 'ig:5'}}), isTrue);
    expect(canTakeTicket({'status': 'open', 'assigned_to': null}), isTrue);
    expect(canTakeTicket({'status': 'open', 'assigned_to': 'u2'}), isFalse);
    expect(ticketReasonLabels['not_answered'], 'AI could not answer');
  });
}
