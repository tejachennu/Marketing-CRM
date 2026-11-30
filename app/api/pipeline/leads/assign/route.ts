import { NextRequest, NextResponse } from 'next/server'
import { isUuid } from '@/lib/pipeline/rules'
import { pipelineAccess, serverError } from '@/lib/pipeline/server'
import { giveDeals } from '@/lib/pipeline/team-moves'

export const runtime = 'nodejs'

// POST { organizationId, ids: [deal ids] (≤200), assignedTo: user id | null, withChat?: true }: give many deals to one
// person (or nobody) at once; with withChat the customers' chats (and their open tickets) go to them too. Managers.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'records.assign')
  if (!access.ok) return access.response
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.filter(isUuid))] as string[] : []
  if (!ids.length) return NextResponse.json({ error: 'Pick the deals to give.' }, { status: 400 })
  if (ids.length > 200) return NextResponse.json({ error: 'Up to 200 deals at a time.' }, { status: 400 })
  if (body?.assignedTo !== null && !isUuid(body?.assignedTo)) return NextResponse.json({ error: 'Choose who gets them.', field: 'assignedTo' }, { status: 400 })
  try {
    const result = await giveDeals(access.ctx.actor, ids, body.assignedTo, { withChat: body?.withChat === true })
    if ('error' in result) return NextResponse.json({ error: result.error, field: 'assignedTo' }, { status: 400 })
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    return serverError('give deals', error)
  }
}
