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
    expect(ticketTiming({'status': 'open', 'created_at': ago(const Duration(hours: 5)), 'first_reply_at': ago(const Duration(hours: 2))}, now), (
      text: 'Replied 2 h ago',
      late: false,
    ));
    expect(ticketTiming({'status': 'resolved', 'created_at': ago(const Duration(days: 9)), 'resolved_at': ago(const Duration(days: 3))}, now), (
      text: 'Solved 3 days ago',
      late: false,
    ));
  });

  test('Customer, Instagram, taking one', () {
    expect(
      ticketCustomer({
        'contacts': {'first_name': 'Asha', 'last_name': 'Rao'},
      }),
      'Asha Rao',
    );
    expect(
      ticketCustomer({
        'contacts': {'phone_number': '919876543210'},
      }),
      '+919876543210',
    );
    expect(
      ticketCustomer({
        'contacts': {'phone_number': 'ig:1789'},
      }),
      'Instagram customer',
    );
    expect(ticketCustomer({}), 'A customer');
    expect(ticketOnInstagram({'channel': 'instagram'}), isTrue);
    expect(
      ticketOnInstagram({
        'contacts': {'phone_number': 'ig:5'},
      }),
      isTrue,
    );
    expect(canTakeTicket({'status': 'open', 'assigned_to': null}), isTrue);
    expect(canTakeTicket({'status': 'open', 'assigned_to': 'u2'}), isFalse);
    expect(ticketReasonLabels['not_answered'], 'AI could not answer');
  });

  test('The customer from the business app in use: booking, bill, order, deal', () {
    // 12:00 UTC = 5:30 pm India time
    final facts = ticketFacts({
      'connectors': ['salon', 'pipeline'],
      'booking': {
        'id': 'b1',
        'startsAt': '2026-12-01T11:00:00Z',
        'status': 'booked',
        'services': ['Facial', 'Threading'],
      },
      'bill': {'id': 'i1', 'number': 'GS-0007', 'total': 1180, 'status': 'unpaid', 'createdAt': '2026-11-28T06:00:00Z'},
      'order': {'id': 'o1', 'number': 'ORD-261130-CD34', 'status': 'shipped', 'paymentStatus': 'paid', 'total': 1499, 'createdAt': '2026-11-29T06:00:00Z'},
      'deal': {'id': 'd1', 'title': 'Bridal package', 'value': 25000, 'stage': 'Quote sent', 'followUpAt': '2026-11-29T05:00:00Z'},
    }, now);
    expect(facts.map((f) => f.kind), ['booking', 'bill', 'order', 'deal']);
    expect(facts[0].title, 'Tomorrow 4:30 pm');
    expect(facts[0].line, 'Facial, Threading');
    expect(facts[1].title, '₹1,180 · Not paid');
    expect(facts[1].line, 'GS-0007 · 28 Nov');
    expect(facts[1].alert, isTrue);
    expect(facts[2].title, '₹1,499 · Shipped');
    expect(facts[2].alert, isFalse);
    expect(facts[3].title, 'Bridal package · ₹25,000');
    expect(facts[3].line, 'Quote sent · Follow-up yesterday 10:30 am');
    // A follow-up that has passed needs attention
    expect(facts[3].alert, isTrue);
    expect(ticketFacts(null, now), isEmpty);
    expect(
      ticketFacts({
        'connectors': ['ecommerce'],
        'booking': null,
        'bill': null,
        'order': null,
        'deal': null,
      }, now),
      isEmpty,
    );
    expect(
      ticketConnectors({
        'connectors': ['ecommerce'],
      }),
      {'ecommerce'},
    );
    expect(ticketConnectors(null), isEmpty);
  });

  test('Times in India time', () {
    expect(ticketWhen('2026-11-30T06:00:00Z', now), 'Today 11:30 am');
    expect(ticketWhen('2026-11-29T06:00:00Z', now), 'Yesterday 11:30 am');
    expect(ticketWhen('2026-12-04T06:00:00Z', now), 'Fri, 4 Dec 11:30 am');
    expect(ticketWhen(null, now), '');
  });

  test('Next ticket after solving one', () {
    final list = [
      {'id': 'a', 'status': 'open'},
      {'id': 'b', 'status': 'open'},
      {'id': 'c', 'status': 'resolved'},
      {'id': 'd', 'status': 'open'},
    ];
    expect(nextTicket(list, 'b')?['id'], 'd');
    expect(nextTicket(list, 'd')?['id'], 'a');
    expect(nextTicket([list.first], 'a'), isNull);
  });

  test('Reply window and a subject from the chat', () {
    final messages = [
      {'sender_type': 'contact', 'body': 'Hi', 'created_at': ago(const Duration(hours: 30))},
      {'sender_type': 'contact', 'body': '  Please   send my bill again  ', 'created_at': ago(const Duration(hours: 3))},
      {'sender_type': 'user', 'body': 'Sure!', 'created_at': ago(const Duration(hours: 2))},
    ];
    expect(ticketWindowOpen(messages, now), isTrue);
    expect(ticketWindowOpen(messages.take(1).toList(), now), isFalse);
    expect(ticketWindowOpen(messages.take(1).toList(), now, hours: 24 * 7), isTrue);
    expect(ticketWindowOpen(const [], now), isFalse);
    expect(ticketSubjectFrom(messages), 'Please send my bill again');
    expect(
      ticketSubjectFrom([
        {'sender_type': 'contact', 'body': 'x' * 120},
      ]).length,
      78,
    );
    expect(ticketSubjectFrom(const []), '');
  });
}
