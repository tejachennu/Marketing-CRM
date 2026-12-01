// What each teammate may do inside the connectors. Mirrors lib/team-permissions.ts on the server (keep them in step):
// admins and managers do everything, viewers only look, agents get the defaults below unless Team says otherwise.

class AccessSwitch {
  const AccessSwitch(this.key, this.connector, this.label, this.help, {required this.agentDefault, required this.view});
  final String key;

  /// 'pipeline' | 'salon' | 'ecommerce'
  final String connector;
  final String label;
  final String help;

  /// What an agent gets when nobody has set this switch
  final bool agentDefault;

  /// Only looks at something (a viewer has it); otherwise it changes something
  final bool view;
}

const accessSwitches = <AccessSwitch>[
  AccessSwitch('leads_assign', 'pipeline', 'Give deals to teammates', 'Hand a deal to someone else in the team.', agentDefault: false, view: false),
  AccessSwitch('leads_delete', 'pipeline', 'Delete deals', 'Remove a deal for good. Without this they can still mark it lost.', agentDefault: false, view: false),
  AccessSwitch('leads_setup', 'pipeline', 'Change stages and pipeline settings', 'Add, rename or remove stages, and turn new chats into deals.', agentDefault: false, view: false),
  AccessSwitch('desk_discount', 'salon', 'Give discounts on bills', 'Take money off a bill at the counter.', agentDefault: true, view: false),
  AccessSwitch('desk_cancel_bill', 'salon', 'Cancel bills', 'Cancel a bill that was already made.', agentDefault: false, view: false),
  AccessSwitch('desk_team', 'salon', 'Team numbers and attendance', 'See each person’s sales and commission, and mark attendance.', agentDefault: false, view: true),
  AccessSwitch('desk_setup', 'salon', 'Change Front Desk setup', 'Services, prices, team list, hours, membership plans, website and messages.', agentDefault: false, view: false),
  AccessSwitch('shop_products', 'ecommerce', 'Add and change products', 'Products, prices, stock, options and spreadsheet upload.', agentDefault: false, view: false),
  AccessSwitch('shop_refunds', 'ecommerce', 'Returns and refunds', 'Accept or decline returns and send money back.', agentDefault: false, view: false),
  AccessSwitch('shop_reports', 'ecommerce', 'Shop reports', 'Sales, customers and visits.', agentDefault: false, view: true),
  AccessSwitch('shop_setup', 'ecommerce', 'Change store setup', 'Website, offers, delivery partners, invoices and WhatsApp messages.', agentDefault: false, view: false),
];

const connectorTeamTitles = {'pipeline': 'Sales Pipeline', 'salon': 'Front Desk', 'ecommerce': 'E-commerce'};

List<AccessSwitch> switchesFor(String connector) => accessSwitches.where((s) => s.connector == connector).toList();

String _roleKey(Object? role) => '${role ?? ''}'.toLowerCase().replaceAll(RegExp(r'[^a-z]'), '');

/// Admins, owners and managers (any spelling the server keeps)
bool _isManager(Map person) => const {'superadmin', 'orgadmin', 'owner', 'admin', 'orgmanager', 'manager', 'saleslead'}.contains(_roleKey(person['role']));
bool _isViewer(Map person) => _roleKey(person['role']) == 'viewer';

/// May this teammate do [key]? Uses the server's answer (`can`) when the team list has it.
bool personHas(Map person, String key) {
  final can = person['can'];
  if (can is Map && can.containsKey(key)) return can[key] == true;
  final item = accessSwitches.where((s) => s.key == key).firstOrNull;
  if (item == null) return false;
  if (_isManager(person)) return true;
  if (_isViewer(person)) return item.view;
  if (!item.view && person['read_only'] == true) return false;
  final own = person['access'];
  if (own is Map && own[key] is bool) return own[key] as bool;
  return item.agentDefault;
}

/// Whether this switch was set for the person (false = they have the standard for agents)
bool personSet(Map person, String key) {
  final own = person['access'];
  return own is Map && own[key] is bool;
}
