import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, serverError, teamOf } from '@/lib/pipeline/server'
import { scoped } from '@/lib/pipeline/store'
import { teamBoard } from '@/lib/pipeline/team-moves'
import { allRows } from '@/lib/salon/rows'
import { istDate } from '@/lib/salon/spoken'

export const runtime = 'nodejs'

// GET ?organizationId: each person's work at a glance (the app's Team tab): open deals and their value, follow-ups
// overdue / due today, hot deals, won this month, tasks due, chats they have. People who see every deal get the whole
// team and "No owner"; others only their own row.
export async function GET(request: NextRequest) {
  const access = await pipelineAccess(request, new URL(request.url).searchParams.get('organizationId'))
  if (!access.ok) return access.response
  const { db, organizationId, actor } = access.ctx
  try {
    const monthStart = new Date(`${istDate().slice(0, 7)}-01T00:00:00+05:30`).toISOString()
    const [team, open, won, tasks, chats] = await Promise.all([
      teamOf(db, organizationId),
      allRows((from, to) => scoped(db.from('leads').select('id, assigned_to, status, value, next_follow_up_at, priority').eq('organization_id', organizationId).eq('status', 'active'), actor).order('id').range(from, to), { max: 10_000 }),
      allRows((from, to) => scoped(db.from('leads').select('id, assigned_to, status, value, won_at').eq('organization_id', organizationId).eq('status', 'won').gte('won_at', monthStart), actor).order('id').range(from, to), { max: 10_000 }),
      // Tasks and chats are extras: a workspace without them (or a read error) still gets its deals
      (async () => {
        let query = db.from('lead_tasks').select('assigned_to, due_at, done_at').eq('organization_id', organizationId).is('done_at', null).lte('due_at', new Date(`${istDate()}T23:59:59+05:30`).toISOString())
        if (!actor.seeAll) query = query.eq('assigned_to', actor.userId)
        const { data } = await query.limit(5000)
        return data || []
      })().catch(() => []),
      (async () => {
        let query = db.from('conversations').select('assigned_to, unread_count').eq('organization_id', organizationId).eq('is_active', true)
        if (!actor.seeAll) query = query.eq('assigned_to', actor.userId)
        const { data } = await query.limit(10_000)
        return data || []
      })().catch(() => []),
    ])
    const board = teamBoard({ team, deals: [...open.rows, ...won.rows], tasks, chats })
    const people = actor.seeAll ? board.people : board.people.filter((row) => row.id === actor.userId)
    return NextResponse.json({ success: true, people, none: actor.seeAll ? board.none : null, me: actor.userId, canAssign: actor.canAssign })
  } catch (error) {
    return serverError('team', error)
  }
}
