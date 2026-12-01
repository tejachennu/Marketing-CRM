import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/app_state.dart';
import 'package:wama_mobile/data/demo_backend.dart';
import 'package:wama_mobile/data/local_store.dart';
import 'package:wama_mobile/data/pipeline_logic.dart';

/// The open problems from the release check, fixed (owner, 1 Dec 2026: "fix all issues").
void main() {
  group('Deals beyond the newest 500', () {
    test('the board\'s deals plus the older ones that are due, each once (the newest copy wins)', () {
      final newest = [
        {'id': 'd1', 'title': 'New', 'next_follow_up_at': null},
        {'id': 'd2', 'title': 'Changed here'},
      ];
      final due = [
        {'id': 'd2', 'title': 'Old copy'},
        {'id': 'd900', 'title': 'Older, due today'},
      ];
      final all = mergeDeals(newest, due);
      expect([for (final d in all) d['id']], ['d1', 'd2', 'd900']);
      expect(all[1]['title'], 'Changed here');
      expect(mergeDeals(null, due).length, 2);
      expect(mergeDeals(newest, null).length, 2);
      expect(mergeDeals(['not a deal', ...newest], const []).length, 2);
    });
  });

  group('A refused offline booking with a bill made after it', () {
    final booking = {
      'organizationId': 'org',
      'client_ref': 'ref-booking',
      'action': {
        'type': 'create_appointment',
        'customer': {'contact_id': null, 'name': 'Priya', 'phone': '+919876543210'},
        'service_ids': ['s1', 's2'],
        'staff_id': 'st1',
        'starts_at': '2026-12-01T06:00:00.000Z',
        'send_whatsapp': true,
      },
    };
    final checkout = {
      'organizationId': 'org',
      'client_ref': 'ref-bill',
      'action': {
        'type': 'complete_and_bill',
        'appointment_id': 'local_booking1',
        'extra_service_ids': ['s3'],
        'staff_ids': ['st1', 'st2', 'st2'],
        'discount': {'type': 'amount', 'value': 50},
        'payment_method': 'upi',
        'send_whatsapp': false,
      },
      '_preview': {'customer_name': 'Priya', 'total': 1180},
    };

    test('the bill becomes a walk-in bill: same customer, services and extras, who did each, discount and payment', () {
      final bill = walkInFromCheckout(booking, checkout, 'local_booking1', 'new-ref')!;
      final action = bill['action'] as Map;
      expect(action['type'], 'walk_in_bill');
      expect(bill['client_ref'], 'new-ref');
      expect(bill['_preview'], checkout['_preview']);
      expect(action['customer'], {'contact_id': null, 'name': 'Priya', 'phone': '+919876543210'});
      expect(action['service_ids'], ['s1', 's2', 's3']);
      expect(action['quantities'], [1, 1, 1]);
      expect(action['staff_ids'], ['st1', 'st2', 'st2']);
      expect(action['staff_id'], isNull, reason: 'two people did the work');
      expect(action['discount'], {'type': 'amount', 'value': 50});
      expect(action['payment_method'], 'upi');
      expect(action['send_whatsapp'], false);
      expect(bill.toString().contains('local_booking1'), isFalse, reason: 'it no longer waits for the booking');
    });

    test('only that booking\'s bill: another change or another booking\'s bill is not turned into one', () {
      expect(walkInFromCheckout(booking, checkout, 'local_other', 'r'), isNull);
      expect(walkInFromCheckout(booking, {'action': {'type': 'cancel', 'appointment_id': 'local_booking1'}}, 'local_booking1', 'r'), isNull);
      expect(walkInFromCheckout({'action': {'type': 'reschedule'}}, checkout, 'local_booking1', 'r'), isNull);
      // People missing from the bill: the booked person did the booked work
      final short = {
        ...checkout,
        'action': {...(checkout['action'] as Map), 'staff_ids': <String>[]},
      };
      final action = walkInFromCheckout(booking, short, 'local_booking1', 'r')!['action'] as Map;
      expect(action['staff_ids'], ['st1', 'st1', 'st1']);
      expect(action['staff_id'], 'st1');
    });

    test('Discard with "Keep the bill" keeps it as a walk-in bill; plain Discard drops both', () async {
      final dir = await Directory.systemTemp.createTemp('wama_fix_all');
      final store = LocalStore();
      await store.open(path: dir.path);
      await store.clear();
      final app = AppState(backend: DemoBackend(offline: true), store: store);
      OutboxItem item(String id, String kind, Map<String, dynamic> body, {String? localId}) => OutboxItem(
        id: id, kind: kind, label: kind == 'booking' ? 'Booking for Priya' : 'Billed · Priya', method: 'POST', path: '/api/salon/act',
        body: body, createdAt: DateTime.now(), localId: localId, state: kind == 'booking' ? OutboxState.failed : OutboxState.waiting,
      );
      Future<OutboxItem> seed() async {
        await store.clear();
        final b = item('o1', 'booking', booking, localId: 'local_booking1');
        await store.putOutbox(b);
        await store.putOutbox(item('o2', 'checkout', checkout, localId: 'local_bill1'));
        return b;
      }

      var b = await seed();
      expect(app.dependentsOf(b).map((o) => o.id), ['o2']);
      await app.discard(b, keepBills: true);
      final left = store.outbox();
      expect(left.length, 1);
      expect(left.single.kind, 'bill');
      expect((left.single.body['action'] as Map)['type'], 'walk_in_bill');
      expect(left.single.localId, 'local_bill1', reason: 'the bill keeps its own id on the phone');

      b = await seed();
      await app.discard(b);
      expect(store.outbox(), isEmpty);
    });
  });
}
