import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/team_access.dart';

/// The app's connector switches follow the server's (lib/team-permissions.ts; tests/team-permissions.test.cjs).
void main() {
  final owner = {'id': 'u1', 'role': 'owner'};
  final manager = {'id': 'u2', 'role': 'org_manager'};
  final agent = {'id': 'u3', 'role': 'sales_employee'};
  final viewer = {'id': 'u5', 'role': 'viewer'};

  test('the same switches as the server, three or more for each connector', () {
    expect(accessSwitches.map((s) => s.key).toSet(), {
      'leads_assign', 'leads_delete', 'leads_setup',
      'desk_discount', 'desk_cancel_bill', 'desk_team', 'desk_setup',
      'shop_products', 'shop_refunds', 'shop_reports', 'shop_setup',
    });
    for (final c in ['pipeline', 'salon', 'ecommerce']) {
      expect(switchesFor(c).length, greaterThanOrEqualTo(3));
      expect(connectorTeamTitles[c], isNotNull);
    }
  });

  test('owners and managers have everything; agents the standard; viewers only look', () {
    for (final s in accessSwitches) {
      expect(personHas(owner, s.key), isTrue);
      expect(personHas(manager, s.key), isTrue);
      expect(personHas(agent, s.key), s.agentDefault, reason: s.key);
      expect(personHas(viewer, s.key), s.view, reason: s.key);
    }
    expect(personHas(agent, 'desk_discount'), isTrue);
    expect(personHas(agent, 'shop_refunds'), isFalse);
  });

  test("an agent's own switches win; read-only agents change nothing", () {
    expect(personHas({...agent, 'access': {'shop_refunds': true}}, 'shop_refunds'), isTrue);
    expect(personHas({...agent, 'access': {'desk_discount': false}}, 'desk_discount'), isFalse);
    expect(personHas({...agent, 'read_only': true, 'access': {'shop_products': true}}, 'shop_products'), isFalse);
    expect(personHas({...agent, 'read_only': true, 'access': {'shop_reports': true}}, 'shop_reports'), isTrue);
    expect(personSet({...agent, 'access': {'shop_refunds': false}}, 'shop_refunds'), isTrue);
    expect(personSet(agent, 'shop_refunds'), isFalse);
  });

  test("the server's answer wins when the team list has it", () {
    expect(personHas({...agent, 'can': {'leads_assign': true}}, 'leads_assign'), isTrue);
    expect(personHas({...manager, 'can': {'leads_assign': false}}, 'leads_assign'), isFalse);
  });
}
