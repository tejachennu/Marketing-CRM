import { NextRequest, NextResponse } from 'next/server'
import { pipelineReport, isUuid } from '@/lib/pipeline/rules'
import { pipelineAccess, serverError, teamOf } from '@/lib/pipeline/server'
import { loadStages, scoped } from '@/lib/pipeline/store'
import { rangeBounds, resolveRange } from '@/lib/salon/ranges'
import { monthlyHistory } from '@/lib/pipeline/history'
import { allRows } from '@/lib/salon/rows'
import { categoryReport } from '@/lib/pipeline/categories'
import { readPipelineSettings } from '@/lib/pipeline/auto-deal'
import { isMissingCategorySchema } from '@/lib/pipeline/categories-store'

export const runtime = 'nodejs'

const COLUMNS = 'id, title, value, status, priority, source, pipeline_stage_id, assigned_to, created_at, won_at, lost_at, won_lost_reason, next_follow_up_at, last_activity_at, expected_close_date'

// GET ?organizationId&preset&from&to&owner: the pipeline's numbers for a date range, and month by month (a salesperson
// who only sees their own work gets their own numbers)
export async function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams
  const access = await pipelineAccess(request, params.get('organizationId'))
  if (!access.ok) return access.response
  const { db, organizationId, actor } = access.ctx
  const range = resolveRange(params.get('preset'), params.get('from'), params.get('to'))
  const owner = params.get('owner')
  try {
    const readLeads = (columns: string) => allRows((from, to) => {
      let query = scoped(db.from('leads').select(columns).eq('organization_id', organizationId), actor)
      if (actor.seeAll && owner === 'none') query = query.is('assigned_to', null)
      else if (actor.seeAll && isUuid(owner)) query = query.eq('assigned_to', owner)
      return query.order('created_at', { ascending: false }).order('id').range(from, to)
    }, { max: 20_000 })
    // With the deal categories; a workspace that never used them has no such columns yet (then without)
    const withCategories = readLeads(`${COLUMNS}, category_id, subcategory_id`).catch((error) => {
      if (isMissingCategorySchema(error) || /category_id|subcategory_id/.test(String(error?.message || error))) return readLeads(COLUMNS)
      throw error
    })
    const [stages, team, leads] = await Promise.all([loadStages(db, organizationId), teamOf(db, organizationId), withCategories])
    const bounds = rangeBounds(range)
    const categories = readPipelineSettings(access.ctx.organization?.pipeline_settings).categories
    // `history`: every month back to the first deal (old deals brought in with their real dates count where they belong);
    // `byCategory`: each category and its sub-categories (deals in, open, won, lost, win rate)
    return NextResponse.json({
      success: true, range, truncated: leads.truncated,
      report: { ...pipelineReport(leads.rows, stages, team, bounds), byCategory: categories.length ? categoryReport(leads.rows as any[], categories, bounds) : [] },
      history: monthlyHistory(leads.rows),
    })
  } catch (error) {
    return serverError('report', error)
  }
}
