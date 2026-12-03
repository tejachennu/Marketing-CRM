/**
 * The team side of the Sales Pipeline (owner, 30 Nov 2026: "mobile app lo kuda sales pipeline manchi strong ga vundali
 * in the sense of team members chat assigning"):
 * - a deal and the customer's chat go to the same person (either way round), with the chat's open ticket;
 * - many deals given out at once (one history line each, one pop-up for the person who gets them);
 * - each person's work at a glance: open deals, follow-ups due, won this month, tasks, chats.
 */

import { sendPush } from '../push'
import { istDate } from '../salon/spoken'
import { ticketsFollowChat } from '../tickets/store'
import { followUpState } from './rules'
import { scoped, type PipelineActor } from './store'

/** Someone who may be given chats: in the team and not view-only. */
export function canHaveChats(person: any): boolean {
  if (!person) return false
  const role = String(person.role || '').toLowerCase().replace(/[^a-z]/g, '')
  return role !== 'viewer' && person.read_only !== true
}

/**
 * The customer's chats go to the deal's new owner (and the chats' open tickets with them). Returns how many moved.
 * `channel: 'instagram'`: only their Instagram chats (a lead from Instagram always brings its Instagram chat along, so
 * the person who gets it can answer there: owner, 3 Dec 2026).
 */
export async function chatsFollowDeal(db: any, organizationId: string, contactId: string | null | undefined, ownerId: string | null | undefined, options: { channel?: 'instagram' } = {}): Promise<number> {
  if (!contactId || !ownerId) return 0
  const { data: person } = await db.from('users').select('*').eq('id', ownerId).eq('organization_id', organizationId).maybeSingle()
  if (!canHaveChats(person)) return 0
  let query = db.from('conversations').select('id, assigned_to').eq('organization_id', organizationId).eq('contact_id', contactId)
  if (options.channel) query = query.eq('channel', options.channel)
  const { data: chats } = await query
  let moved = 0
  for (const chat of chats || []) {
    if (chat.assigned_to === ownerId) continue
    const { error } = await db.from('conversations').update({ assigned_to: ownerId }).eq('id', chat.id).eq('organization_id', organizationId)
    if (error) continue
    await ticketsFollowChat(db, organizationId, chat.id, chat.assigned_to || null, ownerId)
    moved++
  }
  return moved
}

/** The customer's open deals go to the chat's new owner ("give their deal too" when giving a chat). */
export async function dealsFollowChat(db: any, organizationId: string, contactId: string | null | undefined, ownerId: string | null | undefined, byUserId: string | null, ownerName?: string | null): Promise<number> {
  if (!contactId || !ownerId) return 0
  const { data: deals } = await db.from('leads').select('id, assigned_to').eq('organization_id', organizationId).eq('contact_id', contactId).eq('status', 'active')
  const moving = (deals || []).filter((deal: any) => deal.assigned_to !== ownerId)
  if (!moving.length) return 0
  const now = new Date().toISOString()
  const { error } = await db.from('leads').update({ assigned_to: ownerId, updated_at: now, last_activity_at: now }).eq('organization_id', organizationId).in('id', moving.map((d: any) => d.id))
  if (error) return 0
  await db.from('lead_activities').insert(moving.map((deal: any) => ({
    organization_id: organizationId, lead_id: deal.id, user_id: byUserId, activity_type: 'assignment', content: `Given to ${ownerName || 'a teammate'} with the chat`,
  }))).then(() => null, () => null)
  return moving.length
}

/**
 * Give many deals to one person (or to nobody) at once. The caller checked that the actor may give work out. Only deals
 * the actor can see move; each gets a line in its history; the person who gets them gets one pop-up.
 */
export async function giveDeals(actor: PipelineActor, ids: string[], ownerId: string | null, options: { withChat?: boolean } = {}) {
  const { db, organizationId } = actor
  let ownerName = 'No owner'
  if (ownerId) {
    const { data: person } = await db.from('users').select('*').eq('id', ownerId).eq('organization_id', organizationId).maybeSingle()
    if (!person) return { error: 'That person is not in this workspace.' }
    // A Viewer or an agent who can only look cannot work deals (the pickers leave them out; the server refuses too)
    if (!canHaveChats(person)) return { error: `${person.full_name || 'That person'} can only look, so they cannot be given deals.` }
    ownerName = person.full_name || person.email || 'a teammate'
  }
  const { data: deals, error } = await scoped(db.from('leads').select('id, assigned_to, contact_id, title').eq('organization_id', organizationId).in('id', ids), actor)
  if (error) throw new Error(error.message)
  const moving = (deals || []).filter((deal: any) => (deal.assigned_to || null) !== ownerId)
  const now = new Date().toISOString()
  if (moving.length) {
    const result = await db.from('leads').update({ assigned_to: ownerId, updated_at: now, last_activity_at: now }).eq('organization_id', organizationId).in('id', moving.map((d: any) => d.id))
    if (result.error) throw new Error(result.error.message)
    await db.from('lead_activities').insert(moving.map((deal: any) => ({
      organization_id: organizationId, lead_id: deal.id, user_id: actor.userId, activity_type: 'assignment', content: ownerId ? `Given to ${ownerName}` : 'No owner now',
    }))).then(() => null, () => null)
  }
  // The customers' chats go with them (each customer once)
  // Instagram chats go with them even when the WhatsApp chat stays (so the person can answer a lead from Instagram)
  let chats = 0
  if (ownerId) {
    const contacts = [...new Set((deals || []).map((d: any) => d.contact_id).filter(Boolean))] as string[]
    for (const contactId of contacts) chats += await chatsFollowDeal(db, organizationId, contactId, ownerId, options.withChat ? {} : { channel: 'instagram' })
  }
  if (ownerId && ownerId !== actor.userId && moving.length) {
    await sendPush(db, { organizationId, userIds: [ownerId] }, {
      kind: 'deal', title: moving.length === 1 ? 'A deal was given to you' : `${moving.length} deals were given to you`,
      body: moving.length === 1 ? String(moving[0].title || 'Open the Sales Pipeline to see it').slice(0, 80) : 'Open the Sales Pipeline to see them', open: 'deals', tag: `deals:${now}`,
    }).catch(() => 0)
  }
  return { moved: moving.length, chats, ownerName }
}

// ── Each person's work at a glance ──────────────────────────────────────────

export interface TeamRow {
  id: string | null
  name: string
  role: string | null
  open: number
  openValue: number
  overdue: number
  dueToday: number
  hot: number
  wonCount: number
  wonValue: number
  tasksDue: number
  chats: number
  unreadChats: number
}

/**
 * One row per teammate (and "No owner" for deals and chats nobody has): open deals and their value, follow-ups overdue
 * and due today, hot deals, won this month (India time), tasks due by today, chats they have and how many wait unread.
 */
export function teamBoard(input: {
  team: { id: string; full_name?: string | null; email?: string | null; role?: string | null }[]
  deals: { assigned_to?: string | null; status: string; value?: number | string | null; next_follow_up_at?: string | null; priority?: string | null; won_at?: string | null }[]
  tasks?: { assigned_to?: string | null; due_at?: string | null; done_at?: string | null }[]
  chats?: { assigned_to?: string | null; unread_count?: number | null }[]
  now?: number
}): { people: TeamRow[]; none: TeamRow } {
  const now = input.now ?? Date.now()
  const month = istDate(now).slice(0, 7)
  const today = istDate(now)
  const blank = (id: string | null, name: string, role: string | null = null): TeamRow => ({ id, name, role, open: 0, openValue: 0, overdue: 0, dueToday: 0, hot: 0, wonCount: 0, wonValue: 0, tasksDue: 0, chats: 0, unreadChats: 0 })
  const rows = new Map<string, TeamRow>(input.team.map((m) => [m.id, blank(m.id, m.full_name || m.email || 'Teammate', m.role || null)]))
  const none = blank(null, 'No owner')
  const rowOf = (id: string | null | undefined) => (id ? rows.get(id) || (rows.set(id, blank(id, 'Former teammate')), rows.get(id)!) : none)
  const round = (n: number) => Math.round(n * 100) / 100
  for (const deal of input.deals) {
    const row = rowOf(deal.assigned_to)
    if (deal.status === 'active') {
      row.open++
      row.openValue = round(row.openValue + (Number(deal.value) || 0))
      if (deal.priority === 'high') row.hot++
      const state = followUpState(deal.next_follow_up_at, now)
      if (state === 'overdue') row.overdue++
      else if (state === 'today') row.dueToday++
    } else if (deal.status === 'won' && deal.won_at && istDate(deal.won_at).slice(0, 7) === month) {
      row.wonCount++
      row.wonValue = round(row.wonValue + (Number(deal.value) || 0))
    }
  }
  for (const task of input.tasks || []) {
    if (task.done_at || !task.due_at || istDate(task.due_at) > today) continue
    rowOf(task.assigned_to).tasksDue++
  }
  for (const chat of input.chats || []) {
    const row = rowOf(chat.assigned_to)
    row.chats++
    if ((Number(chat.unread_count) || 0) > 0) row.unreadChats++
  }
  const people = [...rows.values()].sort((a, b) => b.overdue + b.dueToday - (a.overdue + a.dueToday) || b.open - a.open || a.name.localeCompare(b.name))
  return { people, none }
}
