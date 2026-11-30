import 'screen_check.dart';

/// The Sales Pipeline screens (owner, 30 Nov 2026: "mobile app lo kuda sales pipeline manchi strong ga vundali in the
/// sense of team members chat assigning") and the sheets behind them: give a deal (with its chat), give out deals
/// nobody has, a person's deals to someone else, won / lost, tasks, the chat's "their open deal goes too".
void main() {
  screenChecks(
    screens: ['pipeline', 'pipeline_list', 'pipeline_follow', 'pipeline_team', 'deal', 'deal_closed', 'new_deal', 'deals_tab'],
    flows: [
      ('deal', ['Give to']),
      ('deal', ['Give to Anitha']),
      ('pipeline_team', ['Give out']),
      ('pipeline', ['Mine']),
      ('pipeline_list', ['Won']),
      ('pipeline_follow', ['Overdue · 4']),
      ('new_deal', ['Hot']),
    ],
  );
}
