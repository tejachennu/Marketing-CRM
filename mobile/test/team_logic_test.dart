import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/format.dart' show initials;
import 'package:wama_mobile/data/team_logic.dart';

/// The app's Team rules follow the server's (lib/rbac.ts, lib/team-access.ts).
void main() {
  final owner = {'id': 'u1', 'role': 'owner', 'full_name': 'Teja'};
  final admin = {'id': 'u9', 'role': 'org_admin', 'full_name': 'Asha'};
  final manager = {'id': 'u2', 'role': 'org_manager', 'full_name': 'Anitha'};
  final agent = {'id': 'u3', 'role': 'sales_employee', 'full_name': 'Ravi', 'see_all': false, 'see_all_chats': null, 'see_all_leads': null};
  final viewer = {'id': 'u5', 'role': 'viewer', 'full_name': 'Kiran'};

  test('roles read like the server: aliases, owner, viewer', () {
    expect(roleLabel(owner), 'Owner');
    expect(roleLabel({'role': 'OrgAdmin'}), 'Admin');
    expect(roleLabel({'role': 'manager'}), 'Manager');
    expect(roleLabel({'role': 'agent'}), 'Agent');
    expect(roleLabel({'role': 'something-new'}), 'Agent');
    expect(roleLabel(viewer), 'Viewer');
    expect(isAdmin(owner), isTrue);
    expect(isManager(viewer), isFalse);
    expect(isAgent(viewer), isFalse);
    expect(isAgent(agent), isTrue);
    expect(assignableRole(owner), 'org_admin');
    expect(assignableRole(viewer), 'viewer');
  });

  test('what an agent sees: own switches, else the older single switch; others see all', () {
    expect(seesAllChats(agent), isFalse);
    expect(seesAllChats({...agent, 'see_all': true}), isTrue);
    expect(seesAllChats({...agent, 'see_all': true, 'see_all_chats': false}), isFalse);
    expect(seesAllLeads({...agent, 'see_all_leads': true}), isTrue);
    expect(seesAllChats(manager), isTrue);
    expect(seesAllLeads(viewer), isTrue);
    expect(viewOnly({...agent, 'read_only': true}), isTrue);
    expect(viewOnly(manager), isFalse);
    expect(accessLine({...agent, 'see_all_chats': true}), 'Agent · all chats, their deals');
  });

  test('who may change what', () {
    // Managers set what agents see, never their own or a manager's
    expect(teamChangeRefusal(manager, agent, access: true), isNull);
    expect(teamChangeRefusal(agent, {...agent, 'id': 'u4'}, access: true), isNotNull);
    expect(teamChangeRefusal(manager, manager, access: true), contains('own'));
    expect(teamChangeRefusal(admin, manager, access: true), contains('always see everything'));
    expect(teamChangeRefusal(admin, viewer, access: true), contains('Viewers'));
    // Only admins change roles or remove; the owner stays; not yourself
    expect(teamChangeRefusal(manager, agent, role: 'org_manager'), contains('Only admins'));
    expect(teamChangeRefusal(admin, agent, role: 'org_manager'), isNull);
    expect(teamChangeRefusal(admin, owner, remove: true), contains('owner'));
    expect(teamChangeRefusal(admin, admin, role: 'sales_employee'), contains('own role'));
    // The last admin cannot step down or go
    expect(teamChangeRefusal(owner, admin, role: 'sales_employee', adminCount: 1), contains('at least one admin'));
    expect(teamChangeRefusal(owner, admin, role: 'sales_employee', adminCount: 2), isNull);
    expect(teamChangeRefusal(owner, admin, remove: true, adminCount: 1), contains('at least one admin'));
    expect(teamChangeRefusal(owner, agent, role: 'boss'), 'Choose a role.');
  });

  test('the team in order: owner, admins, managers, agents, viewers', () {
    final list = sortedTeam([viewer, agent, manager, admin, owner].map((p) => Map<String, dynamic>.from(p)).toList());
    expect(list.map((p) => p['id']), ['u1', 'u9', 'u2', 'u3', 'u5']);
    expect(adminCount([owner, admin, manager].map((p) => Map<String, dynamic>.from(p)).toList()), 2);
    expect(personName({'email': 'ravi@shop.in'}), 'ravi');
    expect(firstName('Ravi Kumar'), 'Ravi');
  });

  test('share evenly: the person with the fewest gets the next one', () {
    final plan = shareEvenly(['a', 'b', 'c', 'd', 'e'], ['u2', 'u3'], {'u2': 3, 'u3': 0});
    expect(plan['u3'], ['a', 'b', 'c', 'e']);
    expect(plan['u2'], ['d']);
    final even = shareEvenly(['a', 'b', 'c'], ['u1', 'u2', 'u3'], const {});
    expect(even, {'u1': ['a'], 'u2': ['b'], 'u3': ['c']});
    expect(shareEvenly(['a'], const [], const {}), isEmpty);
  });

  test('new work shared in turn, in words', () {
    String name(String id) => {'u2': 'Anitha', 'u3': 'Ravi Kumar', 'u4': 'Sneha', 'u5': 'Kiran'}[id] ?? 'Someone';
    expect(shareLine(readShare({'on': true, 'members': ['u2', 'u3']}), name), 'Anitha and Ravi, in turn');
    expect(shareLine(readShare({'on': true, 'members': ['u2']}), name), 'All go to Anitha');
    expect(shareLine(readShare({'on': true, 'members': ['u2', 'u3', 'u4', 'u5']}), name), 'Anitha, Ravi and 2 more, in turn');
    expect(shareLine(readShare({'on': false, 'members': ['u2']}), name), 'Off · given by hand');
    expect(shareLine(readShare({'on': true, 'members': []}), name), 'Off · given by hand');
    expect(canTakeWork(viewer), isFalse);
    expect(canTakeWork({...agent, 'read_only': true}), isFalse);
    expect(canTakeWork(manager), isTrue);
  });

  test('initials skip brackets in front of a word', () {
    expect(initials('Kiran (accounts)'), 'KA');
    expect(initials('Ravi Kumar'), 'RK');
    expect(initials('  anitha '), 'A');
    expect(initials(''), '?');
  });
}
