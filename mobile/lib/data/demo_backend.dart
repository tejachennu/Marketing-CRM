import 'attendance_logic.dart';
import 'demo_attendance.dart';
import 'demo_billing.dart';
import 'demo_commerce.dart';
import 'demo_expenses.dart';
import 'demo_pipeline.dart';
import 'demo_team.dart';
import 'team_access.dart';
import 'demo_launch.dart';
import 'demo_shop_extras.dart';
import 'demo_templates.dart';
import 'demo_media.dart';

import 'dart:async';

import 'backend.dart';
import 'demo_campaigns.dart';
import 'demo_front_desk.dart';
import 'format.dart';

/// Sample data that answers like the real server, so every screen can be tried and shown
/// without an account. Changes made in the demo stay until the app is closed.
class DemoBackend implements Backend {
  DemoBackend({
    this.offline = false,
    this.billing = 'trial',
    this.staff = false,
    this.whatsapp = true,
    this.appointments = true,
    this.viewer = false,
    String? connector,
    bool pipeline = true,
  }) {
    // The business app in use ('salon' Front Desk or 'ecommerce'; demo pictures of a shop: `?shop=1`) and the Sales
    // Pipeline add-on
    if (connector != null) _connectorOn = connector;
    _pipelineOn = pipeline;
    _seed();
    _seedMore();
    // Settings take any value (a saved switch, a cleared field), as the server's row does
    _setup['settings'] = Map<String, dynamic>.from(_setup['settings'] as Map);
    if (!appointments) _walkInOnly();
  }

  /// The business takes appointments (Front Desk → Setup → Appointments); false: a shop that only bills walk-ins.
  final bool appointments;

  /// A walk-in-only shop: appointments switched off, today's bills, no requests, and one visit booked before the
  /// switch (still billable, as on the server).
  void _walkInOnly() {
    (_setup['settings'] as Map)['takes_appointments'] = false;
    final booked = _appointments.where((a) => a['status'] == 'booked').take(1).toList();
    _appointments = [..._appointments.where((a) => a['status'] == 'completed'), ...booked];
    _requests = [];
  }

  /// Pretend there is no internet (to show the offline screens).
  bool offline;

  /// The free trial in the demo: 'trial' (10 days left), 'trial2' (2 days left), 'ended', 'paid'.
  String billing;

  /// Signed in as staff (cannot pay) instead of the owner.
  final bool staff;

  /// Signed in as a viewer: looks only, every change refused (as the server's read-only check).
  final bool viewer;

  /// The business's WhatsApp number is connected (false: chats, campaigns, templates and the booking flow lock).
  final bool whatsapp;


  /// Like the server (lib/billing-gate.ts): once the trial has ended only Billing, sign-in and the profile answer.
  void _refuseWhenPaused(String method, String path) {
    if (billing != 'ended') return;
    final clean = path.split('?').first;
    bool under(String p) => clean == p || clean.startsWith('$p/');
    final open = under('/api/billing') || under('/api/auth') || under('/api/mobile/me') || under('/api/mobile/config') || under('/api/mobile/devices') || (under('/api/organization') && method == 'GET');
    if (!open) throw ApiException(402, 'Your free trial has ended. Choose a plan in Billing to carry on: nothing has been deleted.');
  }

  Map<String, dynamic> _billingAnswer() {
    final left = billing == 'trial2' ? 2 : 10;
    return switch (billing) {
      'ended' => {'exempt': false, 'hasAccess': false, 'status': 'expired', 'onTrial': true, 'trialDaysLeft': 0, 'accessUntil': null, 'plan': {'id': 'growth', 'name': 'Growth', 'price': 2500}},
      'paid' => {'exempt': false, 'hasAccess': true, 'status': 'active', 'onTrial': false, 'trialDaysLeft': null, 'accessUntil': null, 'plan': {'id': 'growth', 'name': 'Growth', 'price': 2500}},
      _ => {'exempt': false, 'hasAccess': true, 'status': 'trialing', 'onTrial': true, 'trialDaysLeft': left, 'accessUntil': null, 'plan': {'id': 'growth', 'name': 'Growth', 'price': 2500}},
    };
  }
  bool _signedIn = true;
  int _seq = 100;

  late Map<String, dynamic> _setup;
  late List<Map<String, dynamic>> _appointments;
  late List<Map<String, dynamic>> _requests;
  late List<Map<String, dynamic>> _invoices;
  late List<Map<String, dynamic>> _contacts;
  late List<Map<String, dynamic>> _conversations;
  late Map<String, List<Map<String, dynamic>>> _messages;
  late List<Map<String, dynamic>> _templates;
  late List<Map<String, dynamic>> _campaigns;
  late List<Map<String, dynamic>> _articles;
  late List<Map<String, dynamic>> _tickets;
  Map<String, dynamic>? _setupCall;
  final List<Map<String, dynamic>> _playground = [];
  final Map<String, String> _codes = {};

  String _id() => '00000000-0000-4000-8000-${(++_seq).toString().padLeft(12, '0')}';

  void _seed() {
    final now = DateTime.now();
    String at(int hour, int minute, [int dayOffset = 0]) {
      final ist = istNow().add(Duration(days: dayOffset));
      return DateTime.utc(ist.year, ist.month, ist.day, hour, minute).subtract(const Duration(hours: 5, minutes: 30)).toIso8601String();
    }

    final services = [
      {'id': 's-haircut', 'category': 'Hair', 'name': 'Haircut (Women)', 'price': 600, 'duration_minutes': 45, 'tax_rate': 18, 'active': true},
      {'id': 's-menscut', 'category': 'Hair', 'name': 'Haircut (Men)', 'price': 300, 'duration_minutes': 30, 'tax_rate': 18, 'active': true},
      {'id': 's-colour', 'category': 'Hair', 'name': 'Global hair colour', 'price': 2500, 'duration_minutes': 120, 'tax_rate': 18, 'active': true},
      {'id': 's-spa', 'category': 'Hair', 'name': 'Hair spa', 'price': 1200, 'duration_minutes': 60, 'tax_rate': 18, 'active': true},
      {'id': 's-facial', 'category': 'Skin', 'name': 'Gold facial', 'price': 1500, 'duration_minutes': 60, 'tax_rate': 18, 'active': true},
      {'id': 's-cleanup', 'category': 'Skin', 'name': 'Clean-up', 'price': 700, 'duration_minutes': 40, 'tax_rate': 18, 'active': true},
      {'id': 's-threading', 'category': 'Skin', 'name': 'Threading', 'price': 80, 'duration_minutes': 15, 'tax_rate': 18, 'active': true},
      {'id': 's-mani', 'category': 'Nails', 'name': 'Manicure', 'price': 500, 'duration_minutes': 40, 'tax_rate': 18, 'active': true},
      {'id': 's-pedi', 'category': 'Nails', 'name': 'Pedicure', 'price': 650, 'duration_minutes': 45, 'tax_rate': 18, 'active': true},
    ];
    _setup = {
      'settings': {
        'business_name': 'Glow Salon',
        'business_type': 'salon',
        'address': 'Shop 4, Road No. 12, Banjara Hills, Hyderabad 500034',
        'email': 'hello@glowsalon.in',
        'invoice_note': 'Thank you! See you again soon.',
        'opens_at': '10:00',
        'closes_at': '21:00',
        'closed_weekdays': [0],
        // Shop holidays: a family function next week, and Republic Day every year
        'holidays': [
          {'id': 'h-family', 'name': 'Family function', 'start': addDay(istToday(), 5), 'days': 1, 'repeat': 'none'},
          {'id': 'h-republic', 'name': 'Republic Day', 'start': suggestedStart('01-26', istToday()), 'days': 1, 'repeat': 'yearly'},
        ],
        'chat_assistant': true,
        'auto_approve_bookings': false,
        'reminders_enabled': true,
        'feedback_enabled': true,
        'feedback_delay_minutes': 120,
        'review_link': 'https://g.page/r/glowsalon/review',
        'gstin': '36ABCDE1234F1Z5',
        'prices_include_tax': true,
        'invoice_prefix': 'GLOW',
        'service_categories': ['Hair', 'Skin', 'Nails'],
        'phone': '+919876500000',
        'booking_flow': {
          'enabled': true,
          'multi_select': true,
          'steps': [
            {
              'id': 's1',
              'type': 'choice',
              'text': 'Is this your first visit?',
              'label': 'First visit',
              'options': ['Yes', 'No'],
            },
            {'id': 's2', 'type': 'services'},
            {'id': 's3', 'type': 'text', 'text': 'Any allergies we should know about?', 'label': 'Allergies'},
            {'id': 's4', 'type': 'staff'},
            {'id': 's5', 'type': 'message', 'text': 'Please come 10 minutes early, {name}.'},
            {
              'id': 's6',
              'type': 'location',
              'name': 'Glow Salon',
              'address': 'Shop 4, Road No. 12, Banjara Hills, Hyderabad',
              'url': 'https://www.google.com/maps/@17.4126,78.4482,17z',
              'text': 'Here is how to find us:',
            },
            {'id': 's7', 'type': 'link', 'text': 'See all our prices before you come.', 'url': 'https://glowsalon.in/prices', 'button': 'See prices'},
            {'id': 's8', 'type': 'datetime', 'text': 'When should we see you for {service}?'},
          ],
        },
      },
      'services': services,
      'staff': [
        {'id': 'st-anitha', 'name': 'Anitha', 'active': true, 'service_ids': [], 'commission_percent': 20, 'phone': '+919811100001'},
        {'id': 'st-lakshmi', 'name': 'Lakshmi', 'active': true, 'service_ids': [], 'commission_percent': 15},
        {
          'id': 'st-ravi',
          'name': 'Ravi',
          'active': true,
          'service_ids': ['s-menscut', 's-colour', 's-spa'],
        },
      ],
    };
    Map<String, dynamic> line(String id, String staff) {
      final s = services.firstWhere((x) => x['id'] == id);
      return {
        'service_id': id,
        'name': s['name'],
        'price': s['price'],
        'duration_minutes': s['duration_minutes'],
        'tax_rate': 18,
        'staff_id': staff,
        'staff_name': staff == 'st-anitha'
            ? 'Anitha'
            : staff == 'st-ravi'
            ? 'Ravi'
            : 'Lakshmi',
      };
    }

    _appointments = [
      {
        'id': _id(),
        'customer_name': 'Priya Sharma',
        'customer_phone': '+919876543210',
        'staff_id': 'st-anitha',
        'starts_at': at(10, 30),
        'ends_at': at(11, 30),
        'status': 'completed',
        'services': [line('s-facial', 'st-anitha')],
        'invoice_id': 'inv-1',
        'source': 'counter',
      },
      {
        'id': _id(),
        'customer_name': 'Rahul Verma',
        'customer_phone': '+919812345678',
        'staff_id': 'st-ravi',
        'starts_at': at(12, 0),
        'ends_at': at(12, 30),
        'status': 'in_service',
        'services': [line('s-menscut', 'st-ravi')],
        'source': 'counter',
      },
      {
        'id': _id(),
        'customer_name': 'Sneha Reddy',
        'customer_phone': '+919900112233',
        'staff_id': 'st-lakshmi',
        'starts_at': at(13, 30),
        'ends_at': at(14, 25),
        'status': 'arrived',
        'services': [line('s-mani', 'st-lakshmi'), line('s-threading', 'st-lakshmi')],
        'source': 'chat',
      },
      {
        'id': _id(),
        'customer_name': 'Kavya Iyer',
        'customer_phone': '+919845098450',
        'staff_id': 'st-anitha',
        'starts_at': at(16, 0),
        'ends_at': at(18, 0),
        'status': 'booked',
        'services': [line('s-colour', 'st-anitha')],
        'source': 'chat',
      },
      {
        'id': _id(),
        'customer_name': 'Arjun Nair',
        'customer_phone': '+971501234567',
        'staff_id': 'st-ravi',
        'starts_at': at(18, 30),
        'ends_at': at(19, 30),
        'status': 'booked',
        'services': [line('s-spa', 'st-ravi')],
        'source': 'counter',
      },
    ];
    _requests = [
      {
        'id': _id(),
        'customer_name': 'Meera Joshi',
        'customer_phone': '+919988776655',
        'starts_at': at(11, 0, 1),
        'ends_at': at(12, 0, 1),
        'status': 'requested',
        'services': [line('s-facial', 'st-lakshmi')],
        'source': 'chat',
      },
    ];
    _invoices = [
      {
        'id': 'inv-1',
        'number': 'GLOW-0042',
        'public_token': 'demo0042',
        'customer_name': 'Priya Sharma',
        'customer_phone': '+919876543210',
        'total': 1500,
        'status': 'paid',
        'payment_method': 'upi',
        'issued_at': at(11, 32),
        'items': [line('s-facial', 'st-anitha')],
      },
      {
        'id': 'inv-2',
        'number': 'GLOW-0041',
        'public_token': 'demo0041',
        'customer_name': 'Walk-in customer',
        'customer_phone': null,
        'total': 380,
        'status': 'paid',
        'payment_method': 'cash',
        'issued_at': at(10, 5),
        'items': [line('s-menscut', 'st-ravi'), line('s-threading', 'st-lakshmi')],
      },
      {
        'id': 'inv-3',
        'number': 'GLOW-0040',
        'public_token': 'demo0040',
        'customer_name': 'Divya Menon',
        'customer_phone': '+919123456780',
        'total': 3200,
        'subtotal': 3400,
        'discount': 200,
        'status': 'unpaid',
        'payment_method': null,
        'issued_at': at(19, 40, -1),
        'items': [line('s-colour', 'st-anitha'), line('s-cleanup', 'st-lakshmi')],
      },
      {
        'id': 'inv-4',
        'number': 'GLOW-0039',
        'public_token': 'demo0039',
        'customer_name': 'Farhan Ali',
        'customer_phone': '+919000011111',
        'total': 650,
        'status': 'void',
        'payment_method': null,
        'issued_at': at(17, 10, -1),
        'items': [line('s-pedi', 'st-lakshmi')],
      },
    ];
    final people = [
      ['Priya', 'Sharma', '+919876543210', 'VIP'],
      ['Rahul', 'Verma', '+919812345678', ''],
      ['Sneha', 'Reddy', '+919900112233', 'Regular'],
      ['Kavya', 'Iyer', '+919845098450', 'VIP'],
      ['Arjun', 'Nair', '+971501234567', 'NRI'],
      ['Meera', 'Joshi', '+919988776655', 'New'],
      ['Divya', 'Menon', '+919123456780', 'Regular'],
      ['Farhan', 'Ali', '+919000011111', ''],
      ['Ananya', 'Rao', '+919555512345', 'Regular'],
      ['Vikram', 'Singh', '+919444455555', ''],
      ['Lakshmi', 'Prasad', '+919333344444', 'Regular'],
      ['Sameer', 'Khan', '+14155550123', 'NRI'],
    ];
    _contacts = [
      for (final p in people)
        {
          'id': _id(),
          'first_name': p[0],
          'last_name': p[1],
          'phone_number': p[2],
          'email': '${p[0].toLowerCase()}@mail.com',
          'tags': p[3].isEmpty ? [] : [p[3]],
          'created_at': now.subtract(Duration(days: people.indexOf(p) * 3)).toIso8601String(),
        },
    ];
    Map<String, dynamic> conv(int i, String last, int minutesAgo, int unread, {bool fromCustomer = true}) {
      final c = _contacts[i];
      return {
        'id': 'conv-$i',
        'contact': c,
        'unread_count': unread,
        'auto_reply_enabled': i != 3,
        // Two chats are given to the signed-in person (u1), so the "Mine" filter has something to show
        'assigned_to': i == 5 || i == 3 ? 'u1' : null,
        'last_message_at': now.subtract(Duration(minutes: minutesAgo)).toIso8601String(),
        'last_message': {'body': last, 'sender_type': fromCustomer ? 'contact' : 'user', 'created_at': now.subtract(Duration(minutes: minutesAgo)).toIso8601String()},
      };
    }

    _conversations = [
      conv(5, 'Can I book a facial tomorrow at 11?', 4, 2),
      conv(0, 'Thank you! Loved the facial 😊', 38, 0),
      conv(3, 'Is 4 pm still fine for my colour?', 95, 1),
      conv(4, 'Booked for 6:30 pm. See you!', 180, 0, fromCustomer: false),
      conv(2, 'What are your timings on Sunday?', 60 * 26, 0),
      conv(6, 'Please send my bill again', 60 * 50, 0),
      // Instagram DMs (Instagram customers have no phone number: "ig:<id>"). Listed only in the Instagram section.
      {
        'id': 'conv-ig',
        'channel': 'instagram',
        'contact': {'id': 'c-ig', 'first_name': 'Meera', 'last_name': 'Iyer', 'phone_number': 'ig:17841400000000901', 'instagram_username': 'meera.iyer'},
        'unread_count': 1,
        'auto_reply_enabled': true,
        'last_message_at': now.subtract(const Duration(minutes: 12)).toIso8601String(),
        'last_message': {'body': 'Is the linen shirt there in size M?', 'sender_type': 'contact', 'created_at': now.subtract(const Duration(minutes: 12)).toIso8601String()},
      },
      {
        'id': 'conv-ig2',
        'channel': 'instagram',
        'contact': {'id': 'c-ig2', 'first_name': 'anmol.here2', 'phone_number': 'ig:5006847006201551'},
        'unread_count': 0,
        'auto_reply_enabled': true,
        'last_message_at': now.subtract(const Duration(days: 9)).toIso8601String(),
        'last_message': {'body': 'Is editing videos still needed ?', 'sender_type': 'user', 'created_at': now.subtract(const Duration(days: 9)).toIso8601String()},
      },
    ];
    List<Map<String, dynamic>> thread(List<List<dynamic>> rows) => [
      for (final r in rows) {'id': _id(), 'body': r[1], 'sender_type': r[0], 'created_at': now.subtract(Duration(minutes: r[2] as int)).toIso8601String(), 'status': r[0] == 'user' ? 'read' : null},
    ];
    _messages = {
      'conv-5':
          thread([
            ['contact', 'Hi, do you have a gold facial?', 30],
            ['user', 'Yes! Gold facial is ₹1,500 and takes about an hour. Which day suits you?', 28],
            ['contact', 'Can I book a facial tomorrow at 11?', 4],
          ])..addAll([
            {'id': _id(), 'body': 'I want this hairstyle', 'media_url': demoPhoto, 'sender_type': 'contact', 'created_at': now.subtract(const Duration(minutes: 3)).toIso8601String()},
            {'id': _id(), 'body': '', 'media_url': demoPdf, 'sender_type': 'contact', 'created_at': now.subtract(const Duration(minutes: 2)).toIso8601String()},
          ]),
      'conv-0': thread([
        ['user', 'Hi Priya, thank you for visiting Glow Salon! 🙏 Your bill GLOW-0042: ₹1,500 (paid, thank you!)', 45],
        ['contact', 'Thank you! Loved the facial 😊', 38],
      ]),
      'conv-ig': thread([
        ['contact', 'Hi! Saw your reel 😍', 20],
        ['user', 'Hi Meera! Thank you. How can we help?', 19],
        ['contact', 'Is the linen shirt there in size M?', 12],
      ]),
      'conv-2': thread([
        ['contact', 'What are your timings on Sunday?', 60 * 26],
      ]),
      // The tickets' chats (tk1, tk2)
      'conv-6': thread([
        ['contact', 'Hi, I came for a facial yesterday and paid ₹1,180 by UPI', 34],
        ['contact', 'But I did not get my bill on WhatsApp. Please send my bill again', 33],
        ['user', 'Sorry about that! Let me connect you with our team.', 32],
      ]),
      'conv-3': thread([
        ['contact', 'Can we move my colour appointment to Saturday?', 300],
        ['user', 'Sure Kavya, let me check Saturday for you.', 240],
        ['contact', 'Is 4 pm still fine for my colour?', 95],
      ]),
      'conv-ig2': thread([
        ['contact', 'Hi, saw your post about video editing', 60 * 24 * 9 + 30],
        ['user', 'Hey hi bro', 60 * 24 * 9],
        ['user', 'Is editing videos still needed ?', 60 * 24 * 9],
      ]),
    };
    String body(String text) => text;
    _templates = [
      {
        'id': 't1',
        'name': 'bill_ready',
        'status': 'APPROVED',
        'quality_score': {'score': 'GREEN'},
        'category': 'UTILITY',
        'language': 'en',
        'components': [
          {'type': 'BODY', 'text': body('Hi {{1}}, thank you for visiting {{2}}! Your bill {{3}} is {{4}}. Tap below to view or download it.')},
          {
            'type': 'BUTTONS',
            'buttons': [
              // A link with a blank at the end, like a real bill template (the sender fills the bill's own ending)
              {
                'type': 'URL',
                'text': 'View bill',
                'url': 'https://wamacrm.magnetora.in/i/{{1}}',
                'example': ['https://wamacrm.magnetora.in/i/7f3k9q'],
              },
            ],
          },
        ],
      },
      {
        'id': 't2',
        'name': 'booking_confirmed',
        'status': 'APPROVED',
        'category': 'UTILITY',
        'language': 'en',
        'components': [
          {'type': 'BODY', 'text': 'Hi {{1}}, your appointment at {{2}} is booked for {{3}}. See you soon!'},
        ],
      },
      {
        'id': 't3',
        'name': 'visit_reminder_te',
        'status': 'APPROVED',
        'category': 'UTILITY',
        'language': 'te',
        'components': [
          {'type': 'BODY', 'text': 'నమస్తే {{1}}, ఈరోజు {{2}} కి మీ అపాయింట్‌మెంట్ ఉంది. త్వరలో కలుద్దాం!'},
        ],
      },
      {
        'id': 't4',
        'name': 'diwali_offer',
        'status': 'APPROVED',
        'category': 'MARKETING',
        'language': 'en',
        'components': [
          {'type': 'HEADER', 'format': 'TEXT', 'text': 'Diwali glow offer ✨'},
          {'type': 'BODY', 'text': 'Hi {{1}}, get 20% off on all facials and hair spa till 15 Nov. Book on WhatsApp now!'},
          {'type': 'FOOTER', 'text': 'Reply STOP to opt out'},
        ],
      },
      {
        'id': 't5',
        'name': 'feedback_request',
        'status': 'PENDING',
        'category': 'UTILITY',
        'language': 'en',
        'components': [
          {'type': 'BODY', 'text': 'Hi {{1}}, how was your visit to {{2}}? Tap below to rate us. It takes less than a minute.'},
        ],
      },
      {
        'id': 't6',
        'name': 'flash_sale',
        'status': 'REJECTED',
        'category': 'MARKETING',
        'language': 'en',
        'rejected_reason': 'INVALID_FORMAT',
        'components': [
          {'type': 'BODY', 'text': 'HURRY!!! Sale today only!!!'},
        ],
      },
    ];
    _campaigns = [
      {
        'id': 'c1',
        'name': 'Diwali glow offer',
        'channel': 'whatsapp',
        'status': 'COMPLETED',
        'template_name': 'diwali_offer',
        'total_contacts': 250,
        'sent_count': 246,
        'delivered_count': 238,
        'read_count': 171,
        'failed_count': 4,
        'active_chats_count': 3,
        'unread_chats_count': 2,
        'created_at': now.subtract(const Duration(days: 6)).toIso8601String(),
      },
      {
        'id': 'c2',
        'name': 'Sunday hair spa',
        'channel': 'whatsapp',
        'status': 'SCHEDULED',
        'template_name': 'diwali_offer',
        'total_contacts': 120,
        'sent_count': 0,
        'scheduled_at': now.add(const Duration(days: 2)).toIso8601String(),
        'created_at': now.subtract(const Duration(hours: 5)).toIso8601String(),
      },
      {
        'id': 'c3',
        'name': 'VIP thank you',
        'channel': 'whatsapp',
        'status': 'RUNNING',
        'template_name': 'bill_ready',
        'total_contacts': 40,
        'sent_count': 26,
        'delivered_count': 24,
        'read_count': 12,
        'failed_count': 0,
        'created_at': now.subtract(const Duration(minutes: 20)).toIso8601String(),
      },
      {
        'id': 'c4',
        'name': 'Monsoon special',
        'channel': 'whatsapp',
        'status': 'FAILED',
        'template_name': 'flash_sale',
        'total_contacts': 90,
        'sent_count': 0,
        'failed_count': 90,
        'created_at': now.subtract(const Duration(days: 21)).toIso8601String(),
      },
    ];
  }

  void _seedMore() {
    final now = DateTime.now();
    _articles = [
      {
        'id': 'kb1',
        'type': 'manual',
        'title': 'Timings',
        'content': 'We are open 10 am to 9 pm, Monday to Saturday. Closed on Sundays.',
        'created_at': now.subtract(const Duration(days: 20)).toIso8601String(),
      },
      {
        'id': 'kb2',
        'type': 'manual',
        'title': 'Parking',
        'content': 'Free parking for two-wheelers in front. Car parking in the basement of the same building.',
        'created_at': now.subtract(const Duration(days: 14)).toIso8601String(),
      },
      {
        'id': 'kb3',
        'type': 'manual',
        'title': 'Gold facial',
        'content': 'Gold facial costs ₹1,500 and takes about 60 minutes. Good for dull skin. Not advised for very sensitive skin.',
        'created_at': now.subtract(const Duration(days: 9)).toIso8601String(),
      },
      {
        'id': 'kb4',
        'type': 'manual',
        'title': 'Cancellation',
        'content': 'Please tell us 2 hours before if you cannot come. No charge for cancelling.',
        'created_at': now.subtract(const Duration(days: 3)).toIso8601String(),
      },
      {
        'id': 'kb5',
        'type': 'manual',
        'title': 'Payment',
        'content': 'We take UPI, cards and cash. GST bill is sent on WhatsApp after every visit.',
        'created_at': now.subtract(const Duration(days: 1)).toIso8601String(),
      },
    ];
    Map<String, dynamic> ticket(String id, int person, String subject, int hoursAgo,
        {String status = 'open', String? assigned, String? reason, String? summary, bool urgent = false, int? repliedHoursAgo, String? note}) {
      final c = _contacts[person];
      return {
        'id': id,
        'conversation_id': 'conv-$person',
        'contact_id': c['id'],
        'status': status,
        'subject': subject,
        'title': subject,
        'assigned_to': assigned,
        'reason': reason,
        'summary': summary,
        'priority': urgent ? 'urgent' : 'normal',
        'ai_paused': reason == 'complaint' || reason == 'asked_person',
        'first_reply_at': repliedHoursAgo == null ? null : now.subtract(Duration(hours: repliedHoursAgo)).toIso8601String(),
        'resolved_at': status == 'resolved' ? now.subtract(Duration(hours: hoursAgo ~/ 2)).toIso8601String() : null,
        'resolved_by': status == 'resolved' ? assigned : null,
        'resolution_note': note,
        'created_at': now.subtract(Duration(hours: hoursAgo)).toIso8601String(),
        'contacts': {'first_name': c['first_name'], 'last_name': c['last_name'], 'phone_number': c['phone_number'], 'email': c['email']},
      };
    }

    _tickets = [
      ticket('tk1', 6, 'Bill not received', 30, assigned: 'u1', reason: 'complaint', urgent: true, summary: 'Paid by UPI but did not get the bill on WhatsApp.'),
      ticket('tk2', 3, 'Wants to move her colour appointment', 5, assigned: 'u2', reason: 'asked_person', repliedHoursAgo: 4),
      ticket('tk3', 2, 'Asking for a bridal package price', 52, reason: 'not_answered'),
      ticket('tk4', 0, 'Refund for a cancelled booking', 75, status: 'resolved', assigned: 'u1', reason: 'complaint', note: 'Refund sent by UPI.'),
      ticket('tk5', 4, 'Complaint about waiting time', 120, status: 'resolved', assigned: 'u2', reason: 'complaint'),
    ];
  }

  Future<void> _wait() async {
    await Future<void>.delayed(const Duration(milliseconds: 250));
    if (offline) throw OfflineException();
  }

  @override
  bool get signedIn => _signedIn;

  void Function(String table, String change, Map<String, dynamic> row)? _live;

  @override
  void live(String organizationId, void Function(String table, String change, Map<String, dynamic> row) onChange) => _live = onChange;

  @override
  void stopLive() => _live = null;

  /// Demo: a customer writes, and a booking request arrives (for the notification screenshots).
  void simulateIncoming() {
    final message = {
      'id': _id(),
      'organization_id': 'org-demo',
      'conversation_id': 'conv-2',
      'body': 'Hi! Do you have a slot this evening for a hair spa?',
      'sender_type': 'contact',
      'created_at': DateTime.now().toUtc().toIso8601String(),
    };
    _messages.putIfAbsent('conv-2', () => []).add(message);
    final conv = _conversations.firstWhere((c) => c['id'] == 'conv-2');
    conv['unread_count'] = ((conv['unread_count'] as num?) ?? 0) + 1;
    conv['last_message'] = {'body': message['body'], 'sender_type': 'contact', 'created_at': message['created_at']};
    conv['last_message_at'] = message['created_at'];
    _requests.add({
      'id': _id(),
      'customer_name': 'Sneha Reddy',
      'customer_phone': '+919900112233',
      'starts_at': DateTime.now().toUtc().add(const Duration(hours: 26)).toIso8601String(),
      'ends_at': DateTime.now().toUtc().add(const Duration(hours: 27)).toIso8601String(),
      'status': 'requested',
      'services': [
        {'name': 'Hair spa', 'price': 1200, 'duration_minutes': 60},
      ],
      'source': 'chat',
    });
    _live?.call('messages', 'INSERT', message);
  }

  @override
  Future<void> signIn(String email, String password) async {
    await _wait();
    _signedIn = true;
  }

  @override
  Future<void> signOut() async => _signedIn = false;

  @override
  Future<void> uploadToStorage(String bucket, String path, String token, List<int> bytes, String contentType) async => _wait();

  @override
  Future<void> signInWithGoogle() async => _signedIn = true;

  /// One business app at a time (Front Desk in the demo until switched), and the Sales Pipeline add-on next to it
  String? _connectorOn = 'salon';
  bool _pipelineOn = true;
  /// The business's currency (More → Currency)
  String _currency = 'INR';

  /// A demo ticket and a chat's messages as the demo server holds them (for tests).
  Map<String, dynamic>? debugTicket(Object? id) => _tickets.cast<Map<String, dynamic>?>().firstWhere((t) => t!['id'] == id, orElse: () => null);
  List<Map<String, dynamic>> debugMessages(Object? conversationId) => _messages[conversationId] ?? const [];

  /// A demo chat as the demo server holds it (for tests).
  Map<String, dynamic>? debugChat(Object? id) {
    for (final c in _conversations) {
      if (c['id'] == id) return c;
    }
    return null;
  }
  Map<String, dynamic> _connectorsAnswer() => {
    'connectors': [
      for (final k in ['salon', 'ecommerce']) {'key': k, 'enabled': _connectorOn == k, 'active': _connectorOn == k, 'addOn': false},
      {'key': 'pipeline', 'enabled': _pipelineOn, 'active': _pipelineOn, 'addOn': true},
    ],
    'plan': {'connectors': 1, 'only': <String>[]},
  };

  late final DemoCampaigns _camp = DemoCampaigns(campaigns: _campaigns, contacts: _contacts, conversations: _conversations);
  late final DemoTemplates _tpl = DemoTemplates(templates: _templates, id: _id);
  final DemoBilling _billing = DemoBilling();
  final DemoCommerce _store = DemoCommerce();
  final DemoShopExtras _shopMore = DemoShopExtras();
  final DemoLaunch _launch = DemoLaunch();
  final DemoExpenses _money = DemoExpenses();
  late final DemoPipeline _pipeline = DemoPipeline(chats: () => _conversations, staff: () => staff);
  late final DemoTeam _team = DemoTeam(staff: () => staff);
  late final DemoFrontDesk _desk = DemoFrontDesk(setup: _setup, invoices: _invoices, contacts: _contacts, templates: _templates, id: _id);
  late final DemoAttendance _attendance = DemoAttendance(
    staff: () => [for (final s in (_setup['staff'] as List? ?? const [])) Map<String, dynamic>.from(s as Map)],
    closed: () => [for (final d in ((_setup['settings'] as Map?)?['closed_weekdays'] as List? ?? const [])) (d as num).toInt()],
    holidays: () => readHolidays((_setup['settings'] as Map?)?['holidays']),
    saveHolidays: (list) => (_setup['settings'] as Map)['holidays'] = list,
  );

  @override
  Future<Map<String, dynamic>> get(String path, [Map<String, String>? query]) async {
    await _wait();
    _refuseWhenPaused('GET', path);
    final desk = _team.get(path, query) ?? _pipeline.get(path, query) ?? _attendance.get(path, query) ?? _money.get(path, query) ?? _launch.get(path, query) ?? _store.get(path, query) ?? _shopMore.get(path, query) ?? _billing.get(path, query) ?? _tpl.get(path, query) ?? _desk.get(path, query) ?? _camp.get(path, query);
    // The website settings also say what its buttons need (as the server's GET /api/salon/website)
    if (desk != null && path == '/api/salon/website') {
      final settings = _setup['settings'] as Map;
      return {...desk, 'takesAppointments': settings['takes_appointments'] != false, 'hasPhone': '${settings['phone'] ?? ''}'.replaceAll(RegExp(r'\D'), '').length >= 10, 'hasAddress': '${settings['address'] ?? ''}'.trim().isNotEmpty};
    }
    if (desk != null) return desk;
    if (path == '/api/salon/appointments' && query?['date'] != null && query!['date'] != istToday()) {
      return {'success': true, 'appointments': [], 'requests': _requests, 'invoices': [], 'attendance': _attendance.notices(query['date']!)};
    }
    switch (path) {
      case '/api/auth/delete-account':
        return {'success': true, 'wholeWorkspace': !staff, 'scope': staff ? 'your login. Your workspace and its data stay for the rest of your team' : 'your login and your whole workspace: customers, chats, bookings, bills, orders, products and settings, for everyone on your team'};
      case '/api/connectors':
        return _connectorsAnswer();
      case '/api/mobile/me':
        return {
          'user': {'id': 'u1', 'name': 'Teja', 'email': 'owner@glowsalon.in', 'role': 'Admin'},
          'organization': {'id': 'org-demo', 'name': 'Glow Salon', 'currency': _currency},
          'can': {'write': !viewer, 'manage': !staff, 'campaigns': !staff, 'seeAll': !staff, 'seeAllChats': !staff, 'seeAllLeads': !staff, 'assign': !staff, 'billing': !staff, 'settings': !staff, 'team': !staff, 'teamManage': !staff},
          // Connector switches (server: lib/team-permissions.ts): staff = an agent with the standard switches
          'access': {for (final item in accessSwitches) item.key: !staff || item.agentDefault},
          'connectors': {'frontDesk': _connectorOn == 'salon', 'ecommerce': _connectorOn == 'ecommerce', 'pipeline': _pipelineOn},
          'frontDesk': {'appointments': (_setup['settings'] as Map)['takes_appointments'] != false},
          'instagram': {'connected': true, 'username': 'glowstore', 'replyHours': 24},
          'billing': _billingAnswer(),
          'whatsapp': {'connected': whatsapp, 'mode': 'own'},
        };
      case '/api/salon/setup':
        return {'success': true, ..._setup};
      case '/api/salon/appointments':
        return {
          'success': true,
          'appointments': _appointments,
          'requests': _requests,
          'invoices': _invoices.where((i) => _appointments.any((a) => a['invoice_id'] == i['id'])).toList(),
          'attendance': _attendance.notices(istToday()),
          // A customer booked Saturday on the website an hour ago
          'fresh': [
            {
              'id': 'ap-web-1',
              'customer_name': 'Sneha Reddy',
              'starts_at': '${addDay(istToday(), 2)}T05:00:00.000Z',
              'created_at': DateTime.now().subtract(const Duration(hours: 1)).toUtc().toIso8601String(),
              'source': 'online',
              'status': 'booked',
              'services': [
                {'name': 'Hair spa'},
              ],
            },
          ],
        };
      case '/api/salon/invoices':
        // Like the server: only the bills issued in the asked dates
        final (from, to) = _rangeDays(query);
        final listed = _invoices.where((i) {
          final day = _istDay(i['issued_at']);
          return day.compareTo(from) >= 0 && day.compareTo(to) <= 0;
        }).toList();
        final paid = listed.where((i) => i['status'] == 'paid');
        final unpaid = listed.where((i) => i['status'] == 'unpaid');
        return {
          'success': true,
          'invoices': listed,
          'summary': {
            'collected': paid.fold<num>(0, (s, i) => s + (i['total'] as num)),
            'billed': listed.where((i) => i['status'] != 'void').fold<num>(0, (s, i) => s + (i['total'] as num)),
            'bills': listed.where((i) => i['status'] != 'void').length,
            'paidCount': paid.length,
            'unpaidCount': unpaid.length,
            'unpaidAmount': unpaid.fold<num>(0, (s, i) => s + (i['total'] as num)),
          },
        };
      case '/api/contacts':
        return {'success': true, 'contacts': _contacts, 'count': _contacts.length};
      case '/api/conversations':
        // Like the server: channel=instagram → Instagram chats only; channel=whatsapp → every other chat
        final channel = query?['channel'];
        bool ig(Map c) => c['channel'] == 'instagram';
        return {'success': true, 'conversations': channel == null ? _conversations : _conversations.where((c) => ig(c) == (channel == 'instagram')).toList()};
      case '/api/messages':
        return {'success': true, 'messages': _messages[query?['conversationId']] ?? []};
      case '/api/whatsapp-templates':
        return {'templates': _templates};
      case '/api/campaigns':
        return {'success': true, 'campaigns': _campaigns};
      case '/api/knowledge':
        return {'articles': _articles};
      case '/api/onboarding':
        return {
          'success': true,
          'show': {'setupCall': _setupCall == null, 'tour': false},
          'business': 'Glow Salon',
          'person': 'Teja',
          'phone': '+919876543210',
          'canManage': true,
          'setupCall': _setupCall,
          'setupCallSkipped': false,
          'plan': {'id': 'business', 'name': 'Business', 'ownWhatsApp': true, 'website': false, 'instagram': false},
          'connector': 'salon',
          'whatsappConnected': false,
        };
      case '/api/tickets':
        // One ticket with the customer from the business app in use (like lib/tickets/customer.ts)
        if (query?['view'] == 'one') {
          final t = _tickets.firstWhere((t) => t['id'] == query?['id'], orElse: () => throw ApiException(404, 'That ticket is not there any more.'));
          final now = DateTime.now().toUtc();
          // Tomorrow at 4:30 pm and 10:30 am India time
          final tomorrow = DateTime.utc(now.year, now.month, now.day + 1);
          final desk = _connectorOn == 'salon', shop = _connectorOn == 'ecommerce';
          return {
            'success': true,
            'ticket': t,
            'customer': {
              'connectors': [?_connectorOn, if (_pipelineOn) 'pipeline'],
              'booking': desk ? {'id': 'bk-demo', 'startsAt': tomorrow.add(const Duration(hours: 11)).toIso8601String(), 'status': 'booked', 'services': ['Gold facial', 'Threading']} : null,
              'bill': desk
                  ? {'id': 'inv-demo', 'number': 'GLOW-0051', 'total': 1180, 'status': t['id'] == 'tk1' ? 'unpaid' : 'paid', 'createdAt': now.subtract(const Duration(days: 1)).toIso8601String(), 'token': null}
                  : null,
              'order': shop
                  ? {'id': 'ord-demo', 'number': 'ORD-261130-CD34', 'status': 'shipped', 'paymentStatus': 'paid', 'total': 1499, 'createdAt': now.subtract(const Duration(days: 1)).toIso8601String()}
                  : null,
              'deal': _pipelineOn ? {'id': 'd5', 'title': 'Wedding party makeup (6)', 'value': 36000, 'stage': 'Talking', 'followUpAt': tomorrow.add(const Duration(hours: 5)).toIso8601String()} : null,
            },
          };
        }
        if (query?['view'] == 'list') {
          final status = query?['status'] == 'resolved' ? 'resolved' : 'open';
          final q = (query?['q'] ?? '').toLowerCase();
          final from = query?['from'];
          final to = query?['to'];
          final show = query?['show'] ?? 'all';
          bool inView(Map t) => switch (show) {
            'waiting' => t['first_reply_at'] == null,
            'urgent' => t['priority'] == 'urgent',
            'mine' => t['assigned_to'] == 'u1',
            'unassigned' => t['assigned_to'] == null,
            'not_answered' => t['reason'] == 'not_answered',
            _ => true,
          };
          final open = _tickets.where((t) => t['status'] == 'open');
          final list = _tickets.where((t) {
            if (t['status'] != status) return false;
            if (status == 'open' && !inView(t)) return false;
            final day = '${t['created_at']}'.substring(0, 10);
            if (from != null && day.compareTo(from) < 0) return false;
            if (to != null && day.compareTo(to) > 0) return false;
            if (q.isEmpty) return true;
            final c = t['contacts'] as Map;
            return '${t['subject']} ${c['first_name']} ${c['last_name']} ${c['phone_number']}'.toLowerCase().contains(q);
          }).toList();
          return {
            'success': true,
            'tickets': list,
            'more': 0,
            'counts': {
              'total': _tickets.length,
              'open': open.length,
              'resolved': _tickets.where((t) => t['status'] == 'resolved').length,
              'waiting': open.where((t) => t['first_reply_at'] == null).length,
              'urgent': open.where((t) => t['priority'] == 'urgent').length,
              'mine': open.where((t) => t['assigned_to'] == 'u1').length,
              'unassigned': open.where((t) => t['assigned_to'] == null).length,
              'solvedToday': _tickets.where((t) => t['status'] == 'resolved' && '${t['resolved_at']}'.startsWith(DateTime.now().toIso8601String().substring(0, 10))).length,
            },
            if (query?['meta'] == '1') ...{
              'team': [
                {'id': 'u1', 'name': 'Teja', 'canReply': true},
                {'id': 'u2', 'name': 'Anitha', 'canReply': true},
                {'id': 'u3', 'name': 'Ravi', 'canReply': true},
              ],
              'me': 'u1',
              'stages': [
                {'id': 'st1', 'name': 'New', 'position': 1},
                {'id': 'st2', 'name': 'Talking', 'position': 2},
                {'id': 'st3', 'name': 'Quote sent', 'position': 3},
              ],
              'can': {'assign': true, 'write': true, 'seeAll': true},
              'pipeline': _pipelineOn,
            },
          };
        }
        return {'success': true, 'tickets': _tickets.where((t) => t['status'] == 'open').toList()};
    }
    throw ApiException(404, 'Not in the demo: $path');
  }

  @override
  Future<Map<String, dynamic>> upload(String path, List<int> bytes, String filename, {Map<String, String> fields = const {}, Duration? timeout}) async {
    await _wait();
    if (path == '/api/whatsapp-templates/upload') return {'handle': '4::demo-sample-$filename'};
    if (path == '/api/salon/logo') {
      (_setup['settings'] as Map)['logo_url'] = 'https://example.com/demo/logo.png';
      return {'success': true, 'settings': _setup['settings']};
    }
    return {'success': true, 'url': 'https://example.com/demo/$filename', 'filename': filename};
  }

  @override
  Future<Map<String, dynamic>> send(String method, String path, Map<String, dynamic> body, {Duration? timeout}) async {
    await _wait();
    _refuseWhenPaused(method, path);
    // A viewer changes nothing (as the server's read-only check); signing in and the phone's own set-up still work
    if (viewer && !path.startsWith('/api/auth') && !path.startsWith('/api/mobile')) {
      throw ApiException(403, 'Your account is read-only. Ask an admin or manager to enable editing.');
    }
    // Paying in the demo opens the workspace again
    if (path.startsWith('/api/billing/subscribe')) billing = 'paid';
    if (path == '/api/settings/currency') {
      if (staff) throw ApiException(403, 'Only the owner or an admin can change the currency.');
      final code = '${body['currency'] ?? ''}'.toUpperCase();
      if (!currencies.any((c) => c.code == code)) throw ApiException(400, 'Choose a currency from the list.');
      _currency = code;
      return {'success': true, 'currency': code};
    }
    if (path == '/api/connectors') {
      final key = '${body['key']}';
      if (key == 'pipeline') {
        // The add-on switches nothing off
        _pipelineOn = body['enabled'] == true;
        return {'success': true, 'switchedOff': const [], ..._connectorsAnswer()};
      }
      final off = body['enabled'] == true && _connectorOn != null && _connectorOn != key ? [_connectorOn] : const [];
      _connectorOn = body['enabled'] == true ? key : (_connectorOn == key ? null : _connectorOn);
      return {'success': true, 'switchedOff': off, ..._connectorsAnswer()};
    }
    final desk = _team.send(method, path, body) ?? _pipeline.send(method, path, body) ?? _attendance.send(method, path, body) ?? _money.send(method, path, body) ?? _launch.send(method, path, body) ?? _store.send(method, path, body) ?? _shopMore.send(method, path, body) ?? _billing.send(method, path, body) ?? _tpl.send(method, path, body) ?? _desk.send(method, path, body) ?? _camp.send(method, path, body);
    if (desk != null) return desk;
    if (path.startsWith('/api/knowledge?id=')) {
      _articles.removeWhere((a) => a['id'] == Uri.parse(path).queryParameters['id']);
      return {'success': true};
    }
    switch (path) {
      case '/api/salon/act':
        return _act(Map<String, dynamic>.from(body['action'] as Map));
      case '/api/contacts':
        final contact = {
          'id': _id(),
          'first_name': body['firstName'],
          'last_name': body['lastName'],
          'phone_number': body['phoneNumber'],
          'email': body['email'],
          'tags': body['tags'] ?? [],
          'created_at': DateTime.now().toIso8601String(),
        };
        _contacts.insert(0, contact);
        return {'success': true, 'contact': contact};
      case '/api/messages/send':
        final list = _messages.putIfAbsent(body['conversationId'], () => []);
        // Like the server: a reply is saved as "[reply:<id>]words", so the quote shows above it
        final replyTo = body['replyToMessageId'];
        final message = {
          'id': _id(),
          'body': replyTo == null ? body['message'] : '[reply:$replyTo]${body['message'] ?? ''}',
          'media_url': body['mediaUrl'],
          'sender_type': 'user',
          'created_at': DateTime.now().toIso8601String(),
          'status': 'sent',
        };
        list.add(message);
        return {'success': true, 'message': message};
      case '/api/campaigns':
        final campaign = {
          'id': _id(),
          'name': body['name'],
          'channel': 'whatsapp',
          'status': body['scheduledAt'] != null ? 'SCHEDULED' : 'PENDING',
          'template_name': body['templateName'],
          'total_contacts': (body['audience'] as List).length,
          'sent_count': 0,
          'created_at': DateTime.now().toIso8601String(),
          'scheduled_at': body['scheduledAt'],
        };
        _campaigns.insert(0, campaign);
        return {'success': true, 'campaign': campaign};
      case '/api/conversations':
        final conv = _conversations.firstWhere((c) => c['id'] == body['conversationId'], orElse: () => throw ApiException(404, 'That chat is not there any more.'));
        if (body['autoReply'] is bool) conv['auto_reply_enabled'] = body['autoReply'];
        if (body['read'] == true) conv['unread_count'] = 0;
        var dealsMoved = 0;
        if (body.containsKey('assignedTo')) {
          if (staff) throw ApiException(403, 'Only managers and admins can give chats to the team.');
          conv['assigned_to'] = body['assignedTo'];
          // "Their open deal goes too" (Sales Pipeline)
          if (body['withDeal'] == true) dealsMoved = _pipeline.dealsFollowChat('${conv['id']}', body['assignedTo'] as String?);
        }
        return {
          'success': true,
          'dealsMoved': dealsMoved,
          'conversation': {'id': conv['id'], 'auto_reply_enabled': conv['auto_reply_enabled'], 'unread_count': conv['unread_count'], 'assigned_to': conv['assigned_to']},
        };
      case '/api/ai/copilot':
        return {
          'suggestions': [
            {'text': 'Yes, tomorrow at 11 am is free for a gold facial (₹1,500, about an hour). Shall I book it for you?', 'article_title': 'Gold facial'},
            {'text': 'Sure! Tomorrow we have 11:00 am and 11:30 am free. Which one suits you?', 'article_title': null},
            {'text': 'Happy to help! Could you share your name so I can book the facial for tomorrow at 11?', 'article_title': null},
          ],
        };
      case '/api/ai/rephrase':
        final text = '${body['text']}'.trim();
        return {
          'rephrased': switch (body['tone']) {
            'professional' => 'Thank you for reaching out. ${text[0].toUpperCase()}${text.substring(1)}${text.endsWith('.') ? '' : '.'} Please let us know if you need anything else.',
            'friendly' => 'Hi! 😊 $text Happy to help!',
            'short' => text.split(RegExp(r'[.!?]')).first.trim(),
            _ => '${text[0].toUpperCase()}${text.substring(1)}${RegExp(r'[.!?]$').hasMatch(text) ? '' : '.'}',
          },
          'tone': body['tone'],
        };
      case '/api/onboarding':
        if (body['action'] == 'setup_call') {
          final phone = '${body['phone'] ?? ''}'.replaceAll(RegExp(r'\D'), '');
          if (phone.length < 10) throw ApiException(400, 'Enter the mobile number our team should call, like 98765 43210.');
          final when = body['time'] == 'any' ? 'soon' : 'in the ${body['time']}';
          _setupCall = {'sentence': 'Our team will call you on +$phone $when.'};
          return {'success': true, 'setupCall': _setupCall};
        }
        return {'success': true};
      case '/api/tickets':
        // Raise a ticket from a chat (one open ticket per chat, like the server)
        if (method == 'POST' && body['ticketId'] == null) {
          final subject = '${body['subject'] ?? ''}'.replaceAll(RegExp(r'\s+'), ' ').trim();
          if (subject.length < 3) throw ApiException(400, 'Write what the customer needs, in a few words.');
          final already = _tickets.where((t) => t['conversation_id'] == body['conversationId'] && t['status'] == 'open');
          if (already.isNotEmpty) return {'success': true, 'ticket': already.first, 'existing': true};
          final conv = _conversations.firstWhere((c) => c['id'] == body['conversationId'], orElse: () => throw ApiException(400, 'Open a chat first.'));
          final c = Map<String, dynamic>.from(conv['contact'] as Map? ?? const {});
          final made = <String, dynamic>{
            'id': _id(),
            'conversation_id': conv['id'],
            'contact_id': c['id'],
            'status': 'open',
            'subject': subject,
            'title': subject,
            'assigned_to': 'u1',
            'reason': 'manual',
            'summary': null,
            'priority': body['priority'] == 'urgent' ? 'urgent' : 'normal',
            'ai_paused': false,
            'first_reply_at': null,
            'resolved_at': null,
            'resolved_by': null,
            'resolution_note': null,
            'created_at': DateTime.now().toIso8601String(),
            if (conv['channel'] == 'instagram') 'channel': 'instagram',
            'contacts': {'first_name': c['first_name'], 'last_name': c['last_name'], 'phone_number': c['phone_number'], 'email': c['email']},
          };
          _tickets.insert(0, made);
          return {'success': true, 'ticket': made, 'existing': false};
        }
        final ticket = _tickets.firstWhere((t) => t['id'] == body['ticketId'], orElse: () => throw ApiException(404, 'That ticket is not there any more.'));
        if (body['status'] != null) {
          ticket['status'] = body['status'];
          final solved = body['status'] == 'resolved';
          ticket['resolved_at'] = solved ? DateTime.now().toIso8601String() : null;
          ticket['resolved_by'] = solved ? 'u1' : null;
          ticket['resolution_note'] = solved && '${body['note'] ?? ''}'.trim().isNotEmpty ? '${body['note']}'.trim() : null;
        }
        if (body.containsKey('assignedTo')) ticket['assigned_to'] = body['assignedTo'];
        if (body['priority'] != null) ticket['priority'] = body['priority'];
        return {'success': true, 'ticket': ticket};
      case '/api/tickets/to-deal':
        final moved = _tickets.firstWhere((t) => t['id'] == body['ticketId'], orElse: () => throw ApiException(404, 'That ticket is not there any more.'));
        if ('${body['title'] ?? ''}'.trim().isEmpty) throw ApiException(400, 'Give the deal a name, like "500 shirts for Mehta Exports".');
        if (body['resolve'] != false) moved['status'] = 'resolved';
        return {
          'success': true,
          'lead': {'id': _id(), 'title': body['title']},
          'resolved': body['resolve'] != false,
        };
      case '/api/knowledge':
        if (method == 'POST') {
          final article = {'id': _id(), 'type': 'manual', 'title': body['title'], 'content': body['content'], 'created_at': DateTime.now().toIso8601String()};
          _articles.insert(0, article);
          return {'success': true, 'article': article};
        }
        final article = _articles.firstWhere((a) => a['id'] == body['id'], orElse: () => throw ApiException(404, 'That answer is not there any more.'));
        article['title'] = body['title'];
        article['content'] = body['content'];
        return {'success': true, 'article': article};
      case '/api/ai/playground-chat':
        final question = '${body['message']}'.toLowerCase();
        final match = _articles.cast<Map<String, dynamic>?>().firstWhere(
          (a) => question.split(RegExp(r'\W+')).any((w) => w.length > 3 && '${a!['title']} ${a['content']}'.toLowerCase().contains(w)),
          orElse: () => null,
        );
        final reply = match == null ? "I'm not sure about that. Let me connect you with our team, they will reply shortly." : '${match['content']}';
        _playground.addAll([
          {'role': 'user', 'content': body['message']},
          {'role': 'assistant', 'content': reply},
        ]);
        return {
          'sessionId': 'demo-session',
          'reply': reply,
          'isRiseTicket': match == null,
          'matchedFaqs': match == null ? [] : [match],
        };
      case '/api/salon/booking-flow/draft':
        return {
          'success': true,
          'notes': [],
          'draft': {
            'welcome': "Hi {name}! Welcome to {business}. Let's book your visit.",
            'steps': [
              {
                'id': 's1',
                'type': 'choice',
                'text': 'Is this your first visit?',
                'label': 'First visit',
                'options': ['Yes', 'No'],
              },
              {'id': 's2', 'type': 'services'},
              {'id': 's3', 'type': 'text', 'text': 'Any allergies we should know about?', 'label': 'Allergies'},
              {'id': 's4', 'type': 'staff'},
              {'id': 's5', 'type': 'message', 'text': 'Please come 10 minutes early.'},
              {'id': 's6', 'type': 'datetime'},
            ],
          },
        };
      case '/api/salon/settings':
        final settings = Map<String, dynamic>.from(_setup['settings']);
        for (final key in ['booking_flow', 'auto_approve_bookings', 'chat_assistant']) {
          if (body.containsKey(key)) settings[key] = body[key];
        }
        _setup['settings'] = settings;
        return {'success': true, 'settings': settings};
      case '/api/auth/delete-account':
        return {'success': true, 'wholeWorkspace': !staff, 'message': 'Request sent. We emailed a copy to you. Our team will check it is you, then delete it.'};
      case '/api/auth/signup/send-code':
        if ('${body['email']}'.isEmpty || !'${body['email']}'.contains('@')) throw ApiException(400, 'Please enter a valid email address');
        if ('${body['password']}'.length < 6) throw ApiException(400, 'Password must be at least 6 characters long');
        _codes['${body['email']}'] = '123456';
        return {'success': true, 'sentTo': body['email'], 'expiresInMinutes': 10, 'resendAfterSeconds': 60};
      case '/api/auth/signup':
        if (_codes['${body['email']}'] != body['code']) throw ApiException(400, 'That code is not right. 4 tries left.');
        _codes.remove('${body['email']}');
        return {'success': true, 'message': 'Account created successfully'};
      case '/api/campaigns/run':
        final c = _campaigns.firstWhere((c) => c['id'] == body['campaignId'], orElse: () => {});
        if (c.isNotEmpty) c['status'] = 'RUNNING';
        return {'success': true};
    }
    throw ApiException(404, 'Not in the demo: $path');
  }

  /// The India date of a moment, like 2026-11-27.
  static String _istDay(Object? iso) {
    final at = DateTime.tryParse('${iso ?? ''}');
    return at == null ? '' : toIst(at).toIso8601String().substring(0, 10);
  }

  /// The dates of a bills range (lib/salon/ranges.ts periodRange): today, yesterday, the last 7 days (the default
  /// the app asks for), this month, last month, or the custom dates.
  static (String, String) _rangeDays(Map<String, String>? query) {
    String day(DateTime d) => d.toIso8601String().substring(0, 10);
    final now = istNow();
    final today = DateTime.utc(now.year, now.month, now.day);
    return switch (query?['preset']) {
      'today' => (day(today), day(today)),
      'yesterday' => (day(today.subtract(const Duration(days: 1))), day(today.subtract(const Duration(days: 1)))),
      'month' => (day(DateTime.utc(today.year, today.month)), day(today)),
      'last_month' => (day(DateTime.utc(today.year, today.month - 1)), day(DateTime.utc(today.year, today.month).subtract(const Duration(days: 1)))),
      'custom' when query?['from'] != null && query?['to'] != null => (query!['from']!, query['to']!),
      _ => (day(today.subtract(const Duration(days: 6))), day(today)),
    };
  }

  Map<String, dynamic> _act(Map<String, dynamic> action) {
    final services = List<Map<String, dynamic>>.from(_setup['services']);
    List<Map<String, dynamic>> lines(List ids) => [for (final id in ids) Map<String, dynamic>.from(services.firstWhere((s) => s['id'] == id))];
    Map<String, dynamic> apptById(String id) => [..._appointments, ..._requests].firstWhere((a) => a['id'] == id, orElse: () => throw ApiException(404, 'That appointment is not there any more.'));
    // As the server bills (computeInvoice): the membership card first (free sessions, its discount), then GST comes
    // out of each price (prices include GST here), the discount off what is left, GST back on; the card's credit
    // then pays what it can
    Map<String, dynamic> bill(String name, String? phone, List<Map<String, dynamic>> lines, String? method) {
      final cardId = action['membership_id'] as String?;
      final items = _launch.applyCard(cardId, lines);
      num round2(num v) => (v * 100).round() / 100;
      num rate(Map i) => (i['tax_rate'] as num? ?? 0).clamp(0, 28);
      final bases = [for (final i in items) (i['price'] as num) * ((i['quantity'] as num?) ?? 1) / (1 + rate(i) / 100)];
      final base = bases.fold<num>(0, (s, b) => s + b);
      final d = action['discount'] as Map?;
      final num off = d == null ? 0 : (d['type'] == 'amount' ? (d['value'] as num).clamp(0, base) : base * (d['value'] as num).clamp(0, 100) / 100);
      num taxable = 0, tax = 0;
      for (var k = 0; k < items.length; k++) {
        final lineTaxable = round2(bases[k] - (base > 0 ? off * bases[k] / base : 0));
        taxable += lineTaxable;
        tax += round2(lineTaxable * rate(items[k]) / 100);
      }
      final total = round2(taxable + tax);
      final cgst = round2(tax / 2);
      final fromCard = _launch.takeCredit(cardId, total);
      final covered = fromCard > 0 && fromCard >= total;
      final invoice = {
        'id': _id(),
        'number': 'GLOW-${(_invoices.length + 39).toString().padLeft(4, '0')}',
        'public_token': 'demo${_invoices.length + 39}',
        'customer_name': name,
        'customer_phone': phone,
        'subtotal': round2(base),
        'discount': round2(off),
        'cgst': cgst,
        'sgst': round2(round2(tax) - cgst),
        'total': total,
        'membership_id': cardId,
        'membership_paid': fromCard,
        'status': covered || method != null ? 'paid' : 'unpaid',
        'payment_method': covered ? 'membership' : method,
        'issued_at': DateTime.now().toUtc().toIso8601String(),
        'items': items,
      };
      _invoices.insert(0, invoice);
      return invoice;
    }

    switch (action['type']) {
      case 'walk_in_bill':
        final c = Map<String, dynamic>.from(action['customer'] ?? {});
        // How many of each, as the server bills it (2 × Threading)
        final counts = (action['quantities'] as List?) ?? const [];
        final items = [
          for (final (i, line) in lines(action['service_ids']).indexed) {...line, 'quantity': i < counts.length ? ((counts[i] as num).round().clamp(1, 99)) : 1},
        ];
        final invoice = bill(c['name'] ?? 'Walk-in customer', c['phone'], items, action['payment_method']);
        return {'success': true, 'invoice': invoice, 'message': 'Billed ${invoice['customer_name']}: ${formatRupees(invoice['total'])}'};
      case 'create_appointment':
        final c = Map<String, dynamic>.from(action['customer'] ?? {});
        final items = lines(action['service_ids']);
        final start = DateTime.parse(action['starts_at']);
        final minutes = items.fold<int>(0, (s, i) => s + (i['duration_minutes'] as int));
        final appt = {
          'id': _id(),
          'customer_name': c['name'],
          'customer_phone': c['phone'],
          'staff_id': action['staff_id'],
          'starts_at': start.toUtc().toIso8601String(),
          'ends_at': start.add(Duration(minutes: minutes)).toUtc().toIso8601String(),
          'status': 'booked',
          'services': items,
          'source': 'counter',
        };
        _appointments.add(appt);
        _appointments.sort((a, b) => a['starts_at'].compareTo(b['starts_at']));
        return {'success': true, 'appointment': appt, 'message': 'Booked ${c['name']}'};
      case 'set_status':
        final appt = apptById(action['appointment_id']);
        appt['status'] = action['status'];
        return {'success': true, 'appointment': appt, 'message': 'Updated'};
      case 'complete_and_bill':
        final appt = apptById(action['appointment_id']);
        final invoice = bill(appt['customer_name'], appt['customer_phone'], [
          ...List<Map<String, dynamic>>.from(appt['services']),
          ...lines(action['extra_service_ids'] ?? const []),
        ], action['payment_method']);
        appt['status'] = 'completed';
        appt['invoice_id'] = invoice['id'];
        return {'success': true, 'appointment': appt, 'invoice': invoice, 'message': 'Billed ${appt['customer_name']}'};
      case 'approve_request':
        final appt = apptById(action['appointment_id']);
        appt['status'] = 'booked';
        _requests.remove(appt);
        return {'success': true, 'appointment': appt, 'message': 'Booking approved'};
      case 'decline_request':
        final appt = apptById(action['appointment_id']);
        _requests.remove(appt);
        return {'success': true, 'message': 'Request declined'};
      case 'pay_invoice':
        final invoice = _invoices.firstWhere((i) => i['id'] == action['invoice_id']);
        invoice['status'] = 'paid';
        invoice['payment_method'] = action['payment_method'];
        return {'success': true, 'invoice': invoice, 'message': 'Marked paid'};
      case 'void_invoice':
        final invoice = _invoices.firstWhere((i) => i['id'] == action['invoice_id']);
        invoice['status'] = 'void';
        return {'success': true, 'invoice': invoice, 'message': 'Bill cancelled'};
      case 'send_invoice':
        return {'success': true, 'message': 'Bill sent on WhatsApp'};
    }
    throw ApiException(400, 'Unknown action.');
  }
}
