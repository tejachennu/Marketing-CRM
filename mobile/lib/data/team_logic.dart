/// Team rules for the app's Team screen, the same as the server's `lib/rbac.ts` (roles, who may change what) and
/// `lib/team-access.ts` (new chats and leads shared in turn). The server checks everything again; these only decide
/// what the screen offers.
library;

/// Lower-cased, letters only: "OrgAdmin", "org_admin" and "org-admin" are the same.
String roleKey(Object? role) => '${role ?? ''}'.toLowerCase().replaceAll(RegExp('[^a-z]'), '');

const _aliases = {
  'superadmin': 'super_admin',
  'orgadmin': 'org_admin',
  'owner': 'org_admin',
  'admin': 'org_admin',
  'orgmanager': 'org_manager',
  'manager': 'org_manager',
  'saleslead': 'org_manager',
  'salesemployee': 'sales_employee',
  'salesemployees': 'sales_employee',
  'member': 'sales_employee',
  'agent': 'sales_employee',
  'viewer': 'sales_employee',
};

const _rank = {'sales_employee': 1, 'org_manager': 2, 'org_admin': 3, 'super_admin': 4};

/// One of super_admin, org_admin, org_manager, sales_employee (an unknown role gets the least).
String canonicalRole(Object? role) => _aliases[roleKey(role)] ?? 'sales_employee';
int roleRank(Map? person) => person == null ? 0 : _rank[canonicalRole(person['role'])]!;

bool isOwner(Map? person) => roleKey(person?['role']) == 'owner';
bool isViewer(Map? person) => roleKey(person?['role']) == 'viewer';
bool isAdmin(Map? person) => roleRank(person) >= 3;
bool isManager(Map? person) => roleRank(person) >= 2;
bool isSuperAdmin(Map? person) => roleRank(person) >= 4;

/// An agent: works only what is given to them, unless they are allowed to see everything.
bool isAgent(Map? person) => person != null && roleRank(person) == 1 && !isViewer(person);

/// The roles a teammate can be given (the owner shows as Admin).
const teamRoles = [
  ('org_admin', 'Admin', 'Everything, including the team, settings and billing.'),
  ('org_manager', 'Manager', 'Every chat, deal and ticket. Gives work to people and sets what agents see. No settings or billing.'),
  ('sales_employee', 'Agent', 'Replies to the chats and works the deals given to them.'),
  ('viewer', 'Viewer', 'Sees everything, cannot reply or change anything.'),
];

/// Owner, Super Admin, Admin, Manager, Agent or Viewer.
String roleLabel(Map? person) {
  if (isOwner(person)) return 'Owner';
  if (isViewer(person)) return 'Viewer';
  return switch (canonicalRole(person?['role'])) {
    'super_admin' => 'Super Admin',
    'org_admin' => 'Admin',
    'org_manager' => 'Manager',
    _ => 'Agent',
  };
}

/// The role picked in the role list for this person.
String assignableRole(Map? person) {
  if (isViewer(person)) return 'viewer';
  final role = canonicalRole(person?['role']);
  return role == 'super_admin' ? 'org_admin' : role;
}

/// What an agent sees: all chats / all deals. Not set yet = the older single "see all" switch. Everyone else sees all.
bool seesAllChats(Map? person) {
  if (person == null) return false;
  if (!isAgent(person)) return true;
  final own = person['see_all_chats'];
  return (own is bool ? own : person['see_all']) == true;
}

bool seesAllLeads(Map? person) {
  if (person == null) return false;
  if (!isAgent(person)) return true;
  final own = person['see_all_leads'];
  return (own is bool ? own : person['see_all']) == true;
}

/// Only reads: viewers always, agents switched to "View only".
bool viewOnly(Map? person) => isViewer(person) || (isAgent(person) && person?['read_only'] == true);

/// A short line under a teammate's name: their role and what they see.
String accessLine(Map person) {
  if (isViewer(person)) return 'Viewer · sees everything, changes nothing';
  if (!isAgent(person)) return '${roleLabel(person)} · sees everything';
  final chats = seesAllChats(person) ? 'all chats' : 'their chats';
  final leads = seesAllLeads(person) ? 'all deals' : 'their deals';
  return 'Agent · $chats, $leads${viewOnly(person) ? ' · view only' : ''}';
}

/// Why [me] may not make this change to [target], or null when it is allowed (the server's `getTeamChangeError`).
/// [adminCount]: admins in the workspace, not counting WAMA's own staff.
String? teamChangeRefusal(Map? me, Map? target, {bool access = false, String? role, bool remove = false, int adminCount = 99}) {
  if (me == null || target == null) return 'Teammate not found.';
  final self = me['id'] != null && me['id'] == target['id'];
  if (access) {
    if (!isManager(me)) return 'Only admins and managers can change what a teammate sees.';
    if (self) return 'You cannot change your own access.';
    if (isManager(target)) return 'Admins and managers always see everything.';
    if (isViewer(target)) return 'Viewers always see everything and change nothing.';
  }
  if (remove || role != null) {
    if (!isAdmin(me)) return 'Only admins can add, remove or change teammates.';
    if (self) return remove ? 'You cannot remove your own account.' : 'You cannot change your own role.';
    if (isSuperAdmin(target) && !isSuperAdmin(me)) return 'Only WAMA staff can change this account.';
    if (isOwner(target) && !isSuperAdmin(me)) return 'The owner cannot be removed or given another role.';
  }
  if (role != null) {
    if (!teamRoles.any((r) => r.$1 == role)) return 'Choose a role.';
    final next = _rank[canonicalRole(role)]!;
    final lastAdmin = isAdmin(target) && !isSuperAdmin(target) && next < 3 && adminCount <= 1;
    if (lastAdmin) return 'A business needs at least one admin. Make someone else an admin first.';
  }
  if (remove && isAdmin(target) && !isSuperAdmin(target) && adminCount <= 1) {
    return 'A business needs at least one admin. Make someone else an admin first.';
  }
  return null;
}

/// Admins in the workspace (WAMA's own staff not counted).
int adminCount(List<Map<String, dynamic>> team) => team.where((p) => isAdmin(p) && !isSuperAdmin(p)).length;

/// The team in a steady order: owner, admins, managers, agents, viewers, then by name.
List<Map<String, dynamic>> sortedTeam(List<Map<String, dynamic>> team) {
  int order(Map p) => isOwner(p) ? 0 : isAdmin(p) ? 1 : isManager(p) ? 2 : isViewer(p) ? 4 : 3;
  return [...team]..sort((a, b) {
    final byRole = order(a).compareTo(order(b));
    if (byRole != 0) return byRole;
    return personName(a).toLowerCase().compareTo(personName(b).toLowerCase());
  });
}

String personName(Map p) {
  final name = '${p['full_name'] ?? ''}'.trim();
  if (name.isNotEmpty) return name;
  final email = '${p['email'] ?? ''}';
  return email.contains('@') ? email.split('@').first : 'Teammate';
}

/// First name only (the people strip and short lines).
String firstName(String name) {
  final parts = name.trim().split(RegExp(r'\s+'));
  return parts.isEmpty || parts.first.isEmpty ? name : parts.first;
}

/// People who can take chats and deals: not viewers, not view-only agents.
bool canTakeWork(Map person) => !isViewer(person) && !(isAgent(person) && person['read_only'] == true);

/// New chats or leads shared in turn: {on, members}.
({bool on, List<String> members}) readShare(Object? raw) {
  final value = raw is Map ? raw : const {};
  final members = [for (final m in (value['members'] as List? ?? const [])) '$m'];
  return (on: value['on'] == true && members.isNotEmpty, members: members);
}

/// "Anitha and Ravi, in turn" / "Anitha, Ravi and 2 more, in turn" / "Off".
String shareLine(({bool on, List<String> members}) share, String Function(String id) nameOf) {
  if (!share.on || share.members.isEmpty) return 'Off · given by hand';
  final names = [for (final id in share.members) firstName(nameOf(id))];
  if (names.length == 1) return 'All go to ${names.first}';
  final shown = names.length > 3 ? '${names.take(2).join(', ')} and ${names.length - 2} more' : '${names.take(names.length - 1).join(', ')} and ${names.last}';
  return '$shown, in turn';
}

/// Share [ids] between [people] one by one, starting with whoever has the fewest open deals ([load]), so the team
/// ends up as even as it can. Returns person id → the deal ids they get (people who get none are left out).
Map<String, List<String>> shareEvenly(List<String> ids, List<String> people, Map<String, int> load) {
  if (people.isEmpty) return const {};
  final counts = {for (final p in people) p: load[p] ?? 0};
  final out = <String, List<String>>{};
  for (final id in ids) {
    // The person with the fewest so far; ties go to the one listed first
    var pick = people.first;
    for (final p in people) {
      if (counts[p]! < counts[pick]!) pick = p;
    }
    counts[pick] = counts[pick]! + 1;
    (out[pick] ??= []).add(id);
  }
  return out;
}

/// "3 deals" / "1 deal".
String dealsWord(int n) => n == 1 ? '1 deal' : '$n deals';
