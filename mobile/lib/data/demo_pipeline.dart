import 'backend.dart';
import 'pipeline_logic.dart';

/// Demo answers for the Sales Pipeline, shaped like the real /api/pipeline routes: four stages, a team of three, a dozen
/// deals (some due today, some overdue, a few with nobody), tasks, history, and three deals whose customers have chats.
class DemoPipeline {
  DemoPipeline({required this.chats, required this.staff}) {
    final now = DateTime.now().toUtc();
    String ago(Duration d) => now.subtract(d).toIso8601String();
    String inTime(Duration d) => now.add(d).toIso8601String();
    final linked = chats().where((c) => c['contact'] is Map && '${(c['contact'] as Map)['phone_number'] ?? ''}'.startsWith('ig:') == false).take(3).toList();
    Map<String, dynamic> contact(int i, String name, String phone, [String? company]) {
      // The first three customers are the demo chats' people, so their deals open the chat
      if (i < linked.length) {
        final c = Map<String, dynamic>.from(linked[i]['contact'] as Map);
        return {'id': c['id'], 'name': '${c['first_name'] ?? ''} ${c['last_name'] ?? ''}'.trim(), 'phone': c['phone_number'], 'whatsapp': null, 'email': null, 'company': company};
      }
      return {'id': 'pc$i', 'name': name, 'phone': phone, 'whatsapp': null, 'email': null, 'company': company};
    }

    final rows = [
      // title, value, stage, owner, priority, follow-up, customer
      ('Bridal package, 3 sittings', 45000, 's3', 'u2', 'high', ago(const Duration(hours: 30)), contact(0, 'Priya Sharma', '919876500001')),
      ('Monthly hair spa plan', 12000, 's2', 'u1', 'medium', inTime(const Duration(hours: 3)), contact(1, 'Kavya Reddy', '919876500002')),
      ('Corporate grooming day', 85000, 's4', 'u1', 'high', ago(const Duration(hours: 4)), contact(2, 'Arjun Motors', '919876500003', 'Arjun Motors')),
      ('Salon franchise enquiry', 250000, 's1', null, 'high', null, contact(3, 'Rahul Mehta', '919876500004', 'Mehta Group')),
      ('Wedding party makeup (6)', 36000, 's2', 'u3', 'medium', inTime(const Duration(days: 1, hours: 2)), contact(4, 'Divya Rao', '919876500005')),
      ('Kids haircut membership', 6000, 's1', null, 'low', null, contact(5, 'Sneha Iyer', '919876500006')),
      ('Skin care course', 18000, 's3', 'u3', 'medium', ago(const Duration(days: 2)), contact(6, 'Lakshmi N', '919876500007')),
      ('Gift cards for staff (20)', 40000, 's4', 'u2', 'high', inTime(const Duration(days: 3)), contact(7, 'Green Leaf Cafe', '919876500008', 'Green Leaf Cafe')),
      ('Pre-bridal 5 sessions', 22000, 's1', 'u3', 'medium', inTime(const Duration(hours: 5)), contact(8, 'Anusha K', '919876500009')),
      ('Hair colour package', 4500, 's2', null, 'low', null, contact(9, 'Meena P', '919876500010')),
    ];
    var n = 0;
    for (final r in rows) {
      n++;
      _deals.add({
        'id': 'd$n', 'title': r.$1, 'value': r.$2, 'status': 'active', 'priority': r.$5, 'source': n.isEven ? 'whatsapp' : 'walk_in',
        'pipeline_stage_id': r.$3, 'assigned_to': r.$4, 'contact_id': (r.$7)['id'], 'contact': r.$7, 'next_follow_up_at': r.$6,
        'last_activity_at': ago(Duration(hours: n * 5)), 'created_at': ago(Duration(days: n * 2)), 'updated_at': ago(Duration(hours: n)),
        'won_lost_reason': null, 'won_at': null, 'lost_at': null, 'product_service': null, 'description': null, 'expected_close_date': null,
      });
    }
    _deals.first.addAll({'category_id': 'c_bridal', 'subcategory_id': 's_makeup', 'description': 'Three sittings before the wedding on 18 Dec. Wants a trial first.'});
    _deals.addAll([
      {'id': 'd11', 'title': 'Annual spa membership', 'value': 30000, 'status': 'won', 'priority': 'medium', 'source': 'referral', 'pipeline_stage_id': 's4', 'assigned_to': 'u2', 'contact_id': 'pc11', 'contact': {'id': 'pc11', 'name': 'Farah Khan', 'phone': '919876500011', 'company': null}, 'next_follow_up_at': null, 'won_at': ago(const Duration(days: 3)), 'lost_at': null, 'won_lost_reason': 'Paid in full', 'created_at': ago(const Duration(days: 20)), 'last_activity_at': ago(const Duration(days: 3))},
      {'id': 'd12', 'title': 'Hair straightening', 'value': 7000, 'status': 'lost', 'priority': 'low', 'source': 'whatsapp', 'pipeline_stage_id': 's2', 'assigned_to': 'u3', 'contact_id': 'pc12', 'contact': {'id': 'pc12', 'name': 'Nisha', 'phone': '919876500012', 'company': null}, 'next_follow_up_at': null, 'won_at': null, 'lost_at': ago(const Duration(days: 5)), 'won_lost_reason': 'Price too high', 'created_at': ago(const Duration(days: 15)), 'last_activity_at': ago(const Duration(days: 5))},
    ]);
    // Who has each linked customer's chat: the first one's chat is with someone else than the deal's owner
    for (var i = 0; i < linked.length; i++) {
      _chatOwner['${linked[i]['id']}'] = i == 0 ? 'u3' : _deals[i]['assigned_to'] as String?;
      _chatOf['${_deals[i]['contact_id']}'] = '${linked[i]['id']}';
    }
    _tasks.addAll([
      {'id': 't1', 'lead_id': 'd1', 'title': 'Call about the trial makeup date', 'kind': 'call', 'due_at': ago(const Duration(hours: 2)), 'assigned_to': 'u2', 'created_by': 'u1', 'done_at': null},
      {'id': 't2', 'lead_id': 'd3', 'title': 'Send the group price list', 'kind': 'whatsapp', 'due_at': inTime(const Duration(hours: 2)), 'assigned_to': 'u1', 'created_by': 'u1', 'done_at': null},
      {'id': 't3', 'lead_id': 'd5', 'title': 'Visit the venue for the setup', 'kind': 'meeting', 'due_at': inTime(const Duration(days: 2)), 'assigned_to': 'u3', 'created_by': 'u1', 'done_at': null},
    ]);
    for (final d in _deals) {
      _history['${d['id']}'] = [
        {'id': 'h${d['id']}a', 'type': 'creation', 'content': 'Deal created', 'created_at': d['created_at'], 'by': 'Teja'},
        if (d['id'] == 'd1') {'id': 'hd1b', 'type': 'call', 'content': 'Spoke to Priya. Wants three sittings before the wedding on 18 Dec.', 'created_at': ago(const Duration(days: 1)), 'by': 'Anitha'},
      ].reversed.toList();
    }
  }

  final List<Map<String, dynamic>> Function() chats;
  final bool Function() staff;

  static const stages = [
    {'id': 's1', 'name': 'New lead', 'position': 1},
    {'id': 's2', 'name': 'Talking', 'position': 2},
    {'id': 's3', 'name': 'Quote sent', 'position': 3},
    {'id': 's4', 'name': 'Negotiation', 'position': 4},
  ];
  static const team = [
    {'id': 'u1', 'full_name': 'Teja', 'email': 'owner@glowsalon.in', 'role': 'org_admin'},
    {'id': 'u2', 'full_name': 'Anitha', 'email': 'anitha@glowsalon.in', 'role': 'org_manager'},
    {'id': 'u3', 'full_name': 'Ravi', 'email': 'ravi@glowsalon.in', 'role': 'sales_employee'},
  ];

  final List<Map<String, dynamic>> _deals = [];
  final List<Map<String, dynamic>> _tasks = [];
  final Map<String, Map<String, dynamic>> _aiSummaries = {};
  // Deal categories, as set up in the pipeline settings
  List<Map<String, dynamic>> _categories = [
    {'id': 'c_bridal', 'name': 'Bridal', 'subs': [{'id': 's_makeup', 'name': 'Makeup'}, {'id': 's_hair', 'name': 'Hair'}]},
    {'id': 'c_party', 'name': 'Party and events', 'subs': [{'id': 's_group', 'name': 'Group booking'}]},
    {'id': 'c_corp', 'name': 'Corporate', 'subs': []},
  ];
  final Map<String, List<Map<String, dynamic>>> _history = {};
  // customer → their chat, chat → who has it
  final Map<String, String> _chatOf = {};
  final Map<String, String?> _chatOwner = {};
  var _seq = 100;

  bool get _seeAll => !staff();
  String get _me => 'u1';
  String _name(Object? id) => ownerName([for (final t in team) Map<String, dynamic>.from(t)], id);

  /// The deals this person may see (staff: their own).
  List<Map<String, dynamic>> get _visible => _seeAll ? _deals : _deals.where((d) => d['assigned_to'] == _me).toList();

  Map<String, dynamic> _find(String id) => _visible.firstWhere((d) => d['id'] == id, orElse: () => throw ApiException(404, 'This deal was not found, or it belongs to someone else.'));

  void _log(String dealId, String type, String content, {String by = 'Teja'}) {
    (_history[dealId] ??= []).insert(0, {'id': 'h${_seq++}', 'type': type, 'content': content, 'created_at': DateTime.now().toUtc().toIso8601String(), 'by': by});
  }

  /// The customer's chats go to the deal's new owner (Ravi can reply; everyone in the demo can).
  int _chatsFollow(Map deal, String? owner) {
    final chat = _chatOf['${deal['contact_id']}'];
    if (chat == null || owner == null || _chatOwner[chat] == owner) return 0;
    _chatOwner[chat] = owner;
    for (final c in chats()) {
      if (c['id'] == chat) c['assigned_to'] = owner;
    }
    return 1;
  }

  /// A chat was given in the chat screen with "their deal too": the customer's open deals follow it.
  int dealsFollowChat(String conversationId, String? owner) {
    if (owner == null) return 0;
    final chat = chats().firstWhere((c) => c['id'] == conversationId, orElse: () => const {});
    final contactId = (chat['contact'] as Map?)?['id'];
    var moved = 0;
    for (final d in _deals.where((d) => d['contact_id'] == contactId && d['status'] == 'active' && d['assigned_to'] != owner)) {
      d['assigned_to'] = owner;
      _log('${d['id']}', 'assignment', 'Given to ${_name(owner)} with the chat');
      moved++;
    }
    _chatOwner[conversationId] = owner;
    return moved;
  }

  Map<String, dynamic>? get(String path, Map<String, String>? query) {
    if (!path.startsWith('/api/pipeline') && path != '/api/ai/summarize') return null;
    final q = query ?? const {};
    if (path == '/api/pipeline') {
      return {
        'success': true, 'stages': stages, 'team': team, 'currency': 'INR',
        'me': {'id': _me, 'seeAll': _seeAll, 'canAssign': _seeAll, 'readOnly': false, 'canManage': _seeAll},
        'counts': {},
      };
    }
    if (path == '/api/pipeline/leads') {
      var list = _visible.where((d) => q['status'] == 'all' || d['status'] == (q['status'] ?? 'active')).toList();
      list = dealsOf(list, switch (q['owner'] ?? '') { 'me' => 'me', 'none' => 'none', final o => o }, _me);
      final words = (q['q'] ?? '').trim().toLowerCase();
      if (words.isNotEmpty) list = list.where((d) => '${d['title']} ${dealCustomer(d)} ${(d['contact'] as Map?)?['phone'] ?? ''}'.toLowerCase().contains(words)).toList();
      // follow=due: a follow-up today or before (like the server)
      if (q['follow'] == 'due') list = list.where((d) => const ['overdue', 'today'].contains(followUpState(d['next_follow_up_at'] as String?, DateTime.now()))).toList();
      list.sort((a, b) => '${b['created_at']}'.compareTo('${a['created_at']}'));
      final offset = int.tryParse(q['offset'] ?? '') ?? 0;
      final limit = int.tryParse(q['limit'] ?? '') ?? 50;
      return {'success': true, 'leads': list.skip(offset).take(limit).toList(), 'hasMore': list.length > offset + limit, 'total': list.length};
    }
    if (path == '/api/pipeline/team') {
      final now = DateTime.now();
      final month = DateTime.now().toUtc().toIso8601String().substring(0, 7);
      Map<String, dynamic> row(String? id, String name, String? role) {
        final mine = _deals.where((d) => d['assigned_to'] == id).toList();
        final open = mine.where((d) => d['status'] == 'active').toList();
        final won = mine.where((d) => d['status'] == 'won' && '${d['won_at']}'.startsWith(month)).toList();
        final states = open.map((d) => followUpState(d['next_follow_up_at'] as String?, now)).toList();
        final chatsHeld = _chatOwner.values.where((o) => o == id).length;
        return {
          'id': id, 'name': name, 'role': role, 'open': open.length, 'openValue': open.fold<num>(0, (s, d) => s + dealValue(d)),
          'overdue': states.where((s) => s == 'overdue').length, 'dueToday': states.where((s) => s == 'today').length, 'hot': open.where((d) => d['priority'] == 'high').length,
          'wonCount': won.length, 'wonValue': won.fold<num>(0, (s, d) => s + dealValue(d)),
          'tasksDue': _tasks.where((t) => t['assigned_to'] == id && t['done_at'] == null && const ['overdue', 'today'].contains(followUpState(t['due_at'] as String?, now))).length,
          'chats': chatsHeld + (id == 'u1' ? 4 : id == 'u2' ? 2 : 0), 'unreadChats': id == 'u1' ? 1 : 0,
        };
      }

      final people = [for (final t in team) row('${t['id']}', '${t['full_name']}', '${t['role']}')];
      return {'success': true, 'people': _seeAll ? people : people.where((p) => p['id'] == _me).toList(), 'none': _seeAll ? row(null, 'No owner', null) : null, 'me': _me, 'canAssign': _seeAll};
    }
    if (path == '/api/pipeline/settings') return {'success': true, 'settings': {'newChatDeal': {'on': false, 'stageId': null}, 'categories': _categories}};
    // The deal's AI summary (as /api/ai/summarize: the last ones written)
    if (path == '/api/ai/summarize') {
      final saved = _aiSummaries[q['leadId']];
      return {'analyses': [?saved]};
    }
    if (path == '/api/pipeline/tasks') {
      final leadId = q['leadId'];
      if (leadId != null) return {'success': true, 'tasks': _tasks.where((t) => t['lead_id'] == leadId).map(_withDeal).toList()};
      final open = _tasks.where((t) => t['done_at'] == null && (_seeAll || t['assigned_to'] == _me)).map(_withDeal).toList()
        ..sort((a, b) => '${a['due_at'] ?? '~'}'.compareTo('${b['due_at'] ?? '~'}'));
      return {'success': true, 'tasks': q['due'] == '1' ? <Map<String, dynamic>>[] : open};
    }
    if (path == '/api/pipeline/contacts') {
      final words = (q['q'] ?? '').toLowerCase();
      final seen = <String>{};
      return {
        'success': true,
        'contacts': [
          for (final d in _deals)
            if (seen.add('${(d['contact'] as Map)['id']}') && '${dealCustomer(d)} ${(d['contact'] as Map)['phone']}'.toLowerCase().contains(words))
              {'id': (d['contact'] as Map)['id'], 'name': (d['contact'] as Map)['name'], 'phone': (d['contact'] as Map)['phone'], 'company': (d['contact'] as Map)['company'], 'exact': false},
        ].take(8).toList(),
      };
    }
    final one = RegExp(r'^/api/pipeline/leads/([^/]+)(/products)?$').firstMatch(path);
    if (one != null) {
      final deal = _find(one.group(1)!);
      if (one.group(2) != null) {
        final lines = deal['id'] == 'd3'
            ? [{'id': 'i1', 'name': 'Grooming day for 40 staff', 'quantity': 1, 'price': 72000, 'discount_percent': 0, 'gst_rate': 18}]
            : <Map<String, dynamic>>[];
        return {'success': true, 'items': lines, 'pricesIncludeGst': true, 'totals': {'total': lines.isEmpty ? 0 : 72000}, 'quotes': deal['id'] == 'd3' ? [{'id': 'q1', 'number': 'Q-0004', 'status': 'sent', 'total': 72000, 'link': 'https://wamacrm.magnetora.in/q/demo', 'viewed_at': DateTime.now().toUtc().toIso8601String(), 'created_at': deal['created_at']}] : []};
      }
      final chat = _chatOf['${deal['contact_id']}'];
      return {'success': true, 'lead': deal, 'history': _history['${deal['id']}'] ?? [], 'conversationId': chat, 'chatOwner': chat == null ? null : _chatOwner[chat]};
    }
    return null;
  }

  Map<String, dynamic> _withDeal(Map<String, dynamic> t) {
    final d = _deals.firstWhere((d) => d['id'] == t['lead_id'], orElse: () => const {});
    return {...t, 'deal': d.isEmpty ? null : {'id': d['id'], 'title': d['title'], 'status': d['status'], 'contact': d['contact']}};
  }

  Map<String, dynamic>? send(String method, String path, Map<String, dynamic> body) {
    if (!path.startsWith('/api/pipeline') && path != '/api/ai/summarize') return null;
    if (path == '/api/pipeline/leads' && method == 'POST') {
      final id = 'd${_seq++}';
      final contact = body['contact_id'] != null
          ? Map<String, dynamic>.from(_deals.firstWhere((d) => (d['contact'] as Map)['id'] == body['contact_id'])['contact'] as Map)
          : {'id': 'pc$id', 'name': '${(body['contact'] as Map?)?['name'] ?? 'Customer'}', 'phone': '${(body['contact'] as Map?)?['phone'] ?? ''}'.replaceAll(RegExp(r'\D'), ''), 'company': (body['contact'] as Map?)?['company']};
      final now = DateTime.now().toUtc().toIso8601String();
      final deal = {
        'id': id, 'title': body['title'], 'value': num.tryParse('${body['value'] ?? ''}'), 'status': 'active', 'priority': body['priority'] ?? 'medium', 'source': body['source'] ?? 'other',
        'pipeline_stage_id': body['pipeline_stage_id'] ?? 's1', 'assigned_to': staff() ? _me : (body.containsKey('assigned_to') ? body['assigned_to'] : _me), 'contact_id': contact['id'], 'contact': contact,
        'next_follow_up_at': body['next_follow_up_at'], 'created_at': now, 'last_activity_at': now, 'won_at': null, 'lost_at': null, 'won_lost_reason': null,
        'description': body['description'], 'category_id': body['category_id'], 'subcategory_id': body['subcategory_id'],
      };
      _deals.insert(0, deal);
      _log(id, 'creation', 'Deal created');
      return {'success': true, 'lead': deal};
    }
    if (path == '/api/pipeline/leads/assign') {
      if (staff()) throw ApiException(403, 'Only managers and admins can give deals to the team.');
      final to = body['assignedTo'] as String?;
      var moved = 0, chatsMoved = 0;
      for (final id in (body['ids'] as List? ?? const [])) {
        final d = _deals.firstWhere((d) => d['id'] == id, orElse: () => const {});
        if (d.isEmpty) continue;
        if (body['withChat'] == true) chatsMoved += _chatsFollow(d, to);
        if (d['assigned_to'] == to) continue;
        d['assigned_to'] = to;
        _log('$id', 'assignment', to == null ? 'No owner now' : 'Given to ${_name(to)}');
        moved++;
      }
      return {'success': true, 'moved': moved, 'chats': chatsMoved, 'ownerName': to == null ? 'No owner' : _name(to)};
    }
    final activity = RegExp(r'^/api/pipeline/leads/([^/]+)/activities$').firstMatch(path);
    if (activity != null) {
      final deal = _find(activity.group(1)!);
      _log('${deal['id']}', '${body['type'] ?? 'note'}', '${body['content'] ?? ''}');
      deal['last_activity_at'] = DateTime.now().toUtc().toIso8601String();
      if (body.containsKey('next_follow_up_at')) deal['next_follow_up_at'] = body['next_follow_up_at'];
      return {'success': true, 'lead': deal, 'history': _history['${deal['id']}']};
    }
    final one = RegExp(r'^/api/pipeline/leads/([^/]+)$').firstMatch(path);
    if (one != null && method == 'PATCH') {
      final deal = _find(one.group(1)!);
      var chatsMoved = 0;
      if (body.containsKey('assigned_to') && body['assigned_to'] != deal['assigned_to']) {
        if (staff()) throw ApiException(400, 'Only managers and admins can give a deal to someone else.');
        deal['assigned_to'] = body['assigned_to'];
        _log('${deal['id']}', 'assignment', body['assigned_to'] == null ? 'No owner now' : 'Given to ${_name(body['assigned_to'])}');
        if (body['with_chat'] == true) chatsMoved = _chatsFollow(deal, body['assigned_to'] as String?);
      }
      if (body.containsKey('pipeline_stage_id') && body['pipeline_stage_id'] != deal['pipeline_stage_id']) {
        deal['pipeline_stage_id'] = body['pipeline_stage_id'];
        _log('${deal['id']}', 'stage_change', 'Moved to ${stages.firstWhere((s) => s['id'] == body['pipeline_stage_id'], orElse: () => const {'name': 'another stage'})['name']}');
      }
      if (body.containsKey('next_follow_up_at')) {
        deal['next_follow_up_at'] = body['next_follow_up_at'];
        _log('${deal['id']}', 'follow_up', body['next_follow_up_at'] == null ? 'Follow-up cleared' : 'Follow-up set');
      }
      for (final key in ['title', 'value', 'priority', 'description']) {
        if (body.containsKey(key)) deal[key] = key == 'value' ? num.tryParse('${body[key] ?? ''}') : body[key];
      }
      if (body.containsKey('category_id') || body.containsKey('subcategory_id')) {
        final cat = body.containsKey('category_id') ? body['category_id'] as String? : deal['category_id'] as String?;
        final sub = body.containsKey('subcategory_id') ? body['subcategory_id'] as String? : (cat == deal['category_id'] ? deal['subcategory_id'] as String? : null);
        if (sub != null && cat == null) throw ApiException(400, 'Choose the category first, then the sub-category.');
        if (cat != deal['category_id'] || sub != deal['subcategory_id']) {
          deal['category_id'] = cat;
          deal['subcategory_id'] = sub;
          _log('${deal['id']}', 'category', cat == null ? 'Category removed' : 'Category: ${categoryLabel(_categories, cat, sub)}');
        }
      }
      final status = body['status'];
      if (status is String && status != deal['status']) {
        final now = DateTime.now().toUtc().toIso8601String();
        if (status == 'lost' && '${body['reason'] ?? ''}'.trim().isEmpty) throw ApiException(400, 'Say why the deal was lost, so the reports can show it.');
        deal['status'] = status;
        deal['won_at'] = status == 'won' ? now : null;
        deal['lost_at'] = status == 'lost' ? now : null;
        deal['won_lost_reason'] = status == 'won' || status == 'lost' ? body['reason'] : null;
        if (status == 'won' || status == 'lost') deal['next_follow_up_at'] = null;
        _log('${deal['id']}', 'status_change', status == 'won' ? 'Won' : status == 'lost' ? 'Lost: ${body['reason']}' : status == 'on_hold' ? 'Put on hold' : 'Reopened');
      }
      return {'success': true, 'lead': deal, 'chatsMoved': chatsMoved};
    }
    if (path == '/api/pipeline/settings' && method == 'PUT') {
      if (staff()) throw ApiException(403, 'Only people allowed to set up the pipeline can change this.');
      if (body['categories'] is List) {
        var n = 0;
        String fresh(String p) => '${p}_demo${DateTime.now().microsecondsSinceEpoch % 100000}${n++}';
        _categories = [
          for (final c in body['categories'] as List)
            if ('${(c as Map)['name'] ?? ''}'.trim().isNotEmpty)
              {
                'id': c['id'] ?? fresh('c'),
                'name': '${c['name']}'.trim(),
                'subs': [for (final s in (c['subs'] as List? ?? const [])) if ('${(s as Map)['name'] ?? ''}'.trim().isNotEmpty) {'id': s['id'] ?? fresh('s'), 'name': '${s['name']}'.trim()}],
              },
        ];
      }
      return {'success': true, 'settings': {'newChatDeal': {'on': false, 'stageId': null}, 'categories': _categories}};
    }
    if (path == '/api/ai/summarize' && method == 'POST') {
      final deal = _deals.firstWhere((d) => d['id'] == body['leadId'], orElse: () => throw ApiException(404, 'Lead not found'));
      final analysis = {
        'summary': '${deal['title']}: the customer is keen and asked about dates. Price was shared; they have not said yes yet.',
        'lead_rating': 'Warm',
        'closure_probability': '60%',
        'suggestions': '1. Call today and confirm the dates.\n2. Send the quote again on WhatsApp.\n3. Offer a small advance to hold the slot.',
        'created_at': DateTime.now().toUtc().toIso8601String(),
      };
      _aiSummaries['${deal['id']}'] = analysis;
      return {'success': true, 'analysis': analysis};
    }
    if (path == '/api/pipeline/tasks' && method == 'POST') {
      final task = {
        'id': 't${_seq++}', 'lead_id': body['leadId'], 'title': body['title'], 'kind': body['kind'] ?? 'todo', 'due_at': body['due_at'],
        'assigned_to': staff() ? _me : (body['assigned_to'] ?? _me), 'created_by': _me, 'done_at': null,
      };
      _tasks.add(task);
      _log('${body['leadId']}', 'task', 'New task · ${task['title']}');
      return {'success': true, 'task': task};
    }
    if (path == '/api/pipeline/tasks' && method == 'PATCH') {
      final task = _tasks.firstWhere((t) => t['id'] == body['taskId'], orElse: () => throw ApiException(404, 'This task was not found.'));
      if (body['done'] is bool) task['done_at'] = body['done'] == true ? DateTime.now().toUtc().toIso8601String() : null;
      return {'success': true, 'task': task};
    }
    if (path.startsWith('/api/pipeline/tasks?') && method == 'DELETE') {
      final id = Uri.parse(path).queryParameters['taskId'];
      _tasks.removeWhere((t) => t['id'] == id);
      return {'success': true};
    }
    return null;
  }
}
