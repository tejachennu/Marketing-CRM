import { isReadOnly } from '@/lib/rbac'
import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, serverError, teamOf } from '@/lib/pipeline/server'
import { loadStages } from '@/lib/pipeline/store'
import { checkDealImport, MAX_DEAL_ROWS } from '@/lib/pipeline/import'
import { importDeals, type OwnerChoice } from '@/lib/pipeline/import-store'

export const runtime = 'nodejs'
export const maxDuration = 300

// POST { organizationId, rows: [[headings…], [cells…]…], defaultStageId?, owner?: 'me' | 'none' | 'turn', fileName? }:
// deals from a spreadsheet, checked again here (same rules as the screen), then saved
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'records.write')
  if (!access.ok) return access.response
  if (!Array.isArray(body?.rows) || body.rows.length < 2) return NextResponse.json({ error: 'The sheet has no rows.' }, { status: 400 })
  if (body.rows.length > MAX_DEAL_ROWS + 1) return NextResponse.json({ error: `Up to ${MAX_DEAL_ROWS} deals at a time. Split the sheet.` }, { status: 400 })
  const { db, organizationId, actor } = access.ctx
  try {
    const [stages, everyone] = await Promise.all([loadStages(db, organizationId), teamOf(db, organizationId)])
    // An owner named in the sheet must be able to work deals: Viewers and people set to "only look" are left out
    // (the row goes to the default owner)
    const team = everyone.filter((m: any) => !isReadOnly(m))
    const check = checkDealImport(body.rows, { stages: stages.map((s: any) => ({ id: s.id, name: s.name })), team })
    if (!check.deals.length) return NextResponse.json({ error: check.errors[0] || 'No deals could be read from the sheet.', errors: check.errors }, { status: 400 })
    const owner: OwnerChoice = body.owner === 'none' || body.owner === 'turn' ? body.owner : 'me'
    const result = await importDeals(actor, check.deals, { defaultStageId: typeof body.defaultStageId === 'string' ? body.defaultStageId : null, owner, fileName: typeof body.fileName === 'string' ? body.fileName : null })
    return NextResponse.json({ success: true, added: result.added, closed: result.closed, skipped: result.skipped, errors: [...check.errors, ...result.problems], warnings: check.warnings.length })
  } catch (error) {
    return serverError('import', error)
  }
}
