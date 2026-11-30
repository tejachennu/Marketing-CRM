import 'backend.dart';
import 'team_access.dart';
import 'team_logic.dart';

/// Demo answers for the Team screen, shaped like the real /api/teammates and /api/team/auto-assign: the owner, a
/// manager, an agent who sees only their own work, a new agent who has not set a password yet, and a viewer.
class DemoTeam {
  DemoTeam({required this.staff});

  /// Signed in as an agent (the demo's `?staff=1`): changes are refused like on the server.
  final bool Function() staff;

  final List<Map<String, dynamic>> _people = [
    {'id': 'u1', 'full_name': 'Teja', 'email': 'owner@glowsalon.in', 'role': 'owner', 'see_all': null, 'read_only': null, 'see_all_chats': null, 'see_all_leads': null, 'created_at': '2026-10-01T09:00:00Z', 'invite_pending': false},
    {'id': 'u2', 'full_name': 'Anitha', 'email': 'anitha@glowsalon.in', 'role': 'org_manager', 'see_all': false, 'read_only': false, 'see_all_chats': null, 'see_all_leads': null, 'created_at': '2026-10-05T09:00:00Z', 'invite_pending': false},
    {'id': 'u3', 'full_name': 'Ravi', 'email': 'ravi@glowsalon.in', 'role': 'sales_employee', 'see_all': false, 'read_only': false, 'see_all_chats': false, 'see_all_leads': false, 'created_at': '2026-10-09T09:00:00Z', 'invite_pending': false},
    {'id': 'u4', 'full_name': 'Sneha', 'email': 'sneha@glowsalon.in', 'role': 'sales_employee', 'see_all': false, 'read_only': false, 'see_all_chats': true, 'see_all_leads': false, 'created_at': '2026-11-28T09:00:00Z', 'invite_pending': true},
    {'id': 'u5', 'full_name': 'Kiran (accounts)', 'email': 'kiran@glowsalon.in', 'role': 'viewer', 'see_all': false, 'read_only': false, 'see_all_chats': null, 'see_all_leads': null, 'created_at': '2026-11-02T09:00:00Z', 'invite_pending': false},
  ];

  Map<String, dynamic> _share = {
    'chats': {'on': true, 'members': ['u2', 'u3']},
    'leads': {'on': false, 'members': <String>[]},
  };

  static const _seats = 5;
  int _next = 6;

  Map<String, dynamic> get _me => _people.firstWhere((p) => p['id'] == (staff() ? 'u3' : 'u1'));

  Map<String, dynamic>? get(String path, Map<String, String>? query) => switch (path) {
    '/api/teammates' => {'success': true, 'teammates': [for (final p in _people) _view(p)], 'seatLimit': _seats},
    '/api/team/auto-assign' => {
      'settings': _share,
      'team': [for (final p in _people.where(canTakeWork)) {'id': p['id'], 'name': p['full_name']}],
    },
    _ => null,
  };

  Map<String, dynamic>? send(String method, String path, Map<String, dynamic> body) {
    final base = path.split('?').first;
    if (base == '/api/team/auto-assign' && method == 'PUT') {
      if (staff()) throw ApiException(403, 'Only admins and managers can assign work to teammates.');
      final next = <String, dynamic>{};
      for (final kind in ['chats', 'leads']) {
        final given = body[kind] is Map ? body[kind] as Map : const {};
        final members = [for (final m in (given['members'] as List? ?? const [])) '$m'];
        if (given['on'] == true && members.isEmpty) throw ApiException(400, 'Pick at least one person to get new ${kind == 'chats' ? 'chats' : 'leads'}.');
        next[kind] = {'on': given['on'] == true, 'members': members};
      }
      _share = next;
      return {'success': true, 'settings': _share};
    }
    if (base != '/api/teammates') return null;
    switch (method) {
      case 'POST':
        final email = '${body['email'] ?? ''}'.trim().toLowerCase();
        final name = '${body['fullName'] ?? ''}'.trim();
        final role = '${body['role'] ?? ''}';
        if (staff() || !isAdmin(_me)) throw ApiException(403, 'Only admins can add, remove or change teammates.');
        if (name.isEmpty || email.isEmpty) throw ApiException(400, 'All fields (email, name, role) are required');
        if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) throw ApiException(400, 'Enter a valid email address');
        if (_people.any((p) => p['email'] == email)) throw ApiException(400, 'Someone with this email is already on a team.');
        if (_people.length >= _seats) throw ApiException(402, 'Your plan has room for $_seats people. Upgrade to add more.');
        final person = {
          'id': 'u${_next++}', 'full_name': name, 'email': email, 'role': role, 'see_all': false, 'read_only': false,
          'see_all_chats': null, 'see_all_leads': null, 'created_at': DateTime.now().toUtc().toIso8601String(), 'invite_pending': true,
        };
        _people.add(person);
        return {'success': true, 'teammate': person, 'inviteSent': true};
      case 'PATCH':
        final target = _people.where((p) => p['id'] == body['userId']).firstOrNull;
        if (target == null) throw ApiException(404, 'Teammate not found');
        final access = body.containsKey('seeAllChats') || body.containsKey('seeAllLeads') || body.containsKey('readOnly') || body.containsKey('access');
        final role = body['role'] as String?;
        final refusal = teamChangeRefusal(_me, target, access: access, role: role, adminCount: adminCount(_people));
        if ((access || role != null) && refusal != null) throw ApiException(403, refusal);
        if (body['resendInvite'] == true && !isAdmin(_me)) throw ApiException(403, 'Only admins can add, remove or change teammates.');
        if (body['readOnly'] is bool) target['read_only'] = body['readOnly'];
        // Connector switches, as the server (lib/team-permissions.ts): true / false, null = back to the standard
        if (body['access'] is Map) {
          final next = Map<String, dynamic>.from((target['access'] as Map?) ?? const {});
          (body['access'] as Map).forEach((key, on) {
            if (!accessSwitches.any((s) => s.key == key)) throw ApiException(400, 'Unknown switch: $key');
            if (on == null) {
              next.remove(key);
            } else {
              next['$key'] = on == true;
            }
          });
          target['access'] = next;
        }
        if (body['seeAllChats'] is bool || body['seeAllLeads'] is bool) {
          final chats = body['seeAllChats'] is bool ? body['seeAllChats'] as bool : seesAllChats(target);
          final leads = body['seeAllLeads'] is bool ? body['seeAllLeads'] as bool : seesAllLeads(target);
          target['see_all_chats'] = chats;
          target['see_all_leads'] = leads;
          target['see_all'] = chats && leads;
        }
        if (role != null) {
          target['role'] = role;
          if (role != 'sales_employee') {
            target['see_all'] = false;
            target['read_only'] = false;
            target['see_all_chats'] = null;
            target['see_all_leads'] = null;
            target['access'] = <String, dynamic>{};
          }
        }
        return {'success': true, 'teammate': _view(target), if (body['resendInvite'] == true) 'inviteSent': true};
      case 'DELETE':
        final id = Uri.parse(path).queryParameters['userId'] ?? body['userId'];
        final target = _people.where((p) => p['id'] == id).firstOrNull;
        if (target == null) throw ApiException(404, 'Teammate not found');
        final refusal = teamChangeRefusal(_me, target, remove: true, adminCount: adminCount(_people));
        if (refusal != null) throw ApiException(403, refusal);
        _people.remove(target);
        for (final kind in ['chats', 'leads']) {
          (_share[kind]['members'] as List).remove(id);
        }
        return {'success': true};
    }
    return null;
  }

  /// A teammate as the server sends it: what they can do in the connectors with the standard filled in
  Map<String, dynamic> _view(Map<String, dynamic> person) {
    final copy = Map<String, dynamic>.from(person)..remove('can');
    return {...copy, 'can': {for (final item in accessSwitches) item.key: personHas(copy, item.key)}};
  }
}
