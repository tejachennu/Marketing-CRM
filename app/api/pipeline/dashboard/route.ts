import { NextRequest, NextResponse } from 'next/server'
import { pipelineReport } from '@/lib/pipeline/rules'
import { pipelineAccess, serverError, teamOf } from '@/lib/pipeline/server'
import { loadStages } from '@/lib/pipeline/store'
import { teamBoard } from '@/lib/pipeline/team-moves'
import { dashboardTeam, formsReport, salesTrend } from '@/lib/pipeline/dashboard'
import { requestsForDashboard } from '@/lib/pipeline/forms-store'
import { rangeBounds, resolveRange } from '@/lib/salon/ranges'
import { allRows } from '@/lib/salon/rows'

export const runtime = 'nodejs'

const COLUMNS = 'id, title, value, status, priority, source, pipeline_stage_id, assigned_to, created_at, won_at, lost_at, won_lost_reason, next_follow_up_at, last_activity_at, expected_close_date'

// GET ?organizationId&preset&from&to: the admin dashboard for a date range: the pipeline's numbers, sales day by day, the
// forms sent from deals, and every teammate's numbers. Only for people who see every deal (admins and managers).
export async function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams
  const access = await pipelineAccess(request, params.get('organizationId'))
  if (!access.ok) return access.response
  const { db, organizationId, actor } = access.ctx
  if (!actor.seeAll) return NextResponse.json({ error: 'The dashboard is for admins and managers who see every deal.' }, { status: 403 })
  const range = resolveRange(params.get('preset'), params.get('from'), params.get('to'))
  const bounds = rangeBounds(range)
  try {
    const [stages, team, leads, chats, requests] = await Promise.all([
      loadStages(db, organizationId),
      teamOf(db, organizationId),
      allRows((from, to) => db.from('leads').select(COLUMNS).eq('organization_id', organizationId).order('created_at', { ascending: false }).order('id').range(from, to), { max: 20_000 }),
      // Chats are an extra: a read error leaves them out
      allRows((from, to) => db.from('conversations').select('id, assigned_to, unread_count').eq('organization_id', organizationId).eq('is_active', true).order('id').range(from, to), { max: 20_000 })
        .then((r) => r.rows, () => []),
      requestsForDashboard(db, organizationId, bounds.start).catch(() => []),
    ])
    const report = pipelineReport(leads.rows, stages, team, bounds)
    const board = teamBoard({ team, deals: leads.rows.filter((l: any) => l.status === 'active'), chats })
    const forms = formsReport(requests, bounds)
    const people = dashboardTeam({ team, byOwner: report.byOwner, board: [...board.people, board.none], forms: forms.byPerson })
    const { byPerson: _byPerson, ...formTotals } = forms
    return NextResponse.json({
      success: true, range, truncated: leads.truncated,
      report: { open: report.open, created: report.created, won: report.won, lost: report.lost, winRate: report.winRate, averageDeal: report.averageDeal, averageDaysToClose: report.averageDaysToClose, followUps: report.followUps, byStage: report.byStage, bySource: report.bySource },
      trend: salesTrend(leads.rows, bounds),
      forms: formTotals,
      people,
      chats: { open: chats.length, unread: chats.filter((c: any) => (Number(c.unread_count) || 0) > 0).length, noOwner: chats.filter((c: any) => !c.assigned_to).length },
    })
  } catch (error) {
    return serverError('dashboard', error)
  }
}
