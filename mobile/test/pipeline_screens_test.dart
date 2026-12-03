import 'screen_check.dart';

/// The Sales Pipeline screens and the Team screen (owner, 30 Nov 2026: "team members chat assigning", then "admin how
/// assign leads to team and team management ... simple and unique design") and the sheets behind them: give a deal
/// (with its chat), share deals nobody has, a person's deals, the follow-up, roles and what an agent sees, adding a
/// person, who gets new chats in turn.
void main() {
  screenChecks(
    screens: ['pipeline', 'pipeline_list', 'pipeline_follow', 'pipeline_team', 'deal', 'deal_closed', 'new_deal', 'deals_tab', 'team_members'],
    flows: [
      ('deal', ['Details']),
      ('deal', ['Details', 'Change']),
      ('deal', ['Details', 'Move']),
      ('deal', ['Details', 'Summarize']),
      ('deal', ['Details', 'Give to Anitha']),
      ('pipeline_team', ['Share']),
      ('pipeline_team', ['Teja (you)']),
      ('pipeline', ['Me']),
      ('pipeline', ['Anitha']),
      ('pipeline_list', ['Won']),
      ('pipeline_follow', ['Overdue · 4']),
      ('new_deal', ['Hot']),
      ('team_members', ['Ravi']),
      ('team_members', ['Anitha']),
      ('team_members', ['Add person']),
      ('team_members', ['New WhatsApp chats']),
    ],
  );
}
