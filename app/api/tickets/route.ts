import { NextRequest, NextResponse } from 'next/server'
import { sendPush } from '@/lib/push'
import { createClient } from '@supabase/supabase-js'
import { verifyOrgAccess, verifyRecordAccess } from '@/lib/api-auth-helper'
import { can, canSeeAllChats, describeDenied } from '@/lib/rbac'
import { isUuid } from '@/lib/record-visibility'
import { isConnectorOn } from '@/lib/connectors'
import { afterTicketResolved } from '@/lib/ai/knowledge-store'
import { istDate } from '@/lib/salon/spoken'
import { canTake, cleanTicketNote, cleanTicketSubject, readPriority, readTicketStatus, readTicketView } from '@/lib/tickets/rules'
import { raiseTicket, TICKET_BASE, ticketExtras, updateTicket } from '@/lib/tickets/store'
import { ticketCustomer } from '@/lib/tickets/customer'

// Tickets (owner, 30 Nov 2026: "improve the tickets flow"). GET lists them (the Tickets page and the app), POST raises
// one from a chat, PATCH gives one to someone, marks it urgent, solves it (with a note) or opens it again.

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase environment variables')
  }
  return createClient(supabaseUrl, supabaseKey)
}

const CONTACT = 'contacts ( first_name, last_name, phone_number, email )'
const oneContact = (t: any) => ({ ...t, contacts: Array.isArray(t.contacts) ? t.contacts[0] : t.contacts })

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const orgId = searchParams.get('organizationId')

    if (!orgId) {
      return NextResponse.json({ error: 'Missing organizationId' }, { status: 400 })
    }

    const authResult = await verifyOrgAccess(request, orgId)
    if (!authResult.authorized) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const supabase = getSupabaseClient()
    // The Tickets page and the app: views, search, dates, a page, the counts, and the team and stages
    if (searchParams.get('view') === 'list') return listTickets(supabase, orgId, authResult.user, searchParams)
    // One ticket (a pop-up or a link opens it)
    if (searchParams.get('view') === 'one') return oneTicket(supabase, orgId, authResult.user, searchParams.get('id'))

    // Every open ticket (the app's offline copy)
    const extras = await ticketExtras(supabase, orgId)
    let query = supabase
      .from('tickets')
      .select(`${TICKET_BASE}, ${extras ? `${extras}, ` : ''}contacts ( first_name, last_name, phone_number )`)
      .eq('organization_id', orgId)
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(500)
    // Someone who only sees their own work gets the tickets given to them
    if (!canSeeAllChats(authResult.user)) query = query.eq('assigned_to', authResult.user.id)
    const { data: tickets, error } = await query
    if (error) throw error

    return NextResponse.json({ success: true, tickets: (tickets || []).map(oneContact) })
  } catch (error: any) {
    console.error('[API] Get tickets error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to retrieve tickets' },
      { status: 500 }
    )
  }
}

const PAGE = 20

const clean = (value: string | null) => String(value || '').replace(/[%,()*\\]/g, ' ').trim().slice(0, 60)

/** The start of today in India time (for "Solved today"). */
const todayStart = () => new Date(`${istDate()}T00:00:00+05:30`).toISOString()

async function listTickets(supabase: any, orgId: string, user: any, params: URLSearchParams) {
  const status = readTicketStatus(params.get('status'))
  const offset = Math.max(0, Math.floor(Number(params.get('offset')) || 0))
  const limit = Math.min(50, Math.max(1, Math.floor(Number(params.get('limit')) || PAGE)))
  const own = !canSeeAllChats(user)
  const mine = (query: any) => (own ? query.eq('assigned_to', user.id) : query)
  const extras = await ticketExtras(supabase, orgId)
  const hasHandoff = Boolean(extras)
  const hasFlow = extras.includes('resolved_by')

  // The list asked for. `show` is the page's views; `waiting`, `urgent` and `reason` are the app's older filters.
  const view = readTicketView(params.get('show') || (params.get('waiting') === '1' ? 'waiting' : params.get('urgent') === '1' ? 'urgent' : ''))
  const narrow = (query: any) => {
    if (status !== 'open') return query
    if (view === 'waiting' && hasHandoff) return query.is('first_reply_at', null)
    if (view === 'urgent' && hasHandoff) return query.eq('priority', 'urgent')
    if (view === 'not_answered' && hasHandoff) return query.eq('reason', 'not_answered')
    if (view === 'mine') return query.eq('assigned_to', user.id)
    if (view === 'unassigned') return query.is('assigned_to', null)
    return query
  }

  let query = narrow(mine(supabase.from('tickets')
    .select(`${TICKET_BASE}, ${extras ? `${extras}, ` : ''}${CONTACT}`, { count: 'exact' })
    .eq('organization_id', orgId).eq('status', status)))
  const reason = params.get('reason')
  if (hasHandoff && reason && /^[a-z_]{2,20}$/.test(reason)) query = query.eq('reason', reason)
  const search = clean(params.get('q'))
  if (search) {
    const { data: people } = await supabase.from('contacts').select('id').eq('organization_id', orgId)
      .or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,phone_number.ilike.%${search}%`).limit(200)
    const ids = (people || []).map((c: any) => c.id)
    const words = hasHandoff ? `subject.ilike.%${search}%,summary.ilike.%${search}%` : `subject.ilike.%${search}%`
    query = query.or(ids.length ? `${words},contact_id.in.(${ids.join(',')})` : words)
  }
  const from = params.get('from')
  const to = params.get('to')
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) query = query.gte('created_at', new Date(`${from}T00:00:00+05:30`).toISOString())
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) query = query.lte('created_at', new Date(`${to}T23:59:59.999+05:30`).toISOString())

  // "Needs you first" (the page): urgent, then the ones still waiting for a reply, oldest first. Else newest first
  // (solved: the latest solved first).
  if (params.get('sort') === 'queue' && status === 'open') {
    if (hasHandoff) query = query.order('priority', { ascending: false }).order('first_reply_at', { ascending: true, nullsFirst: true })
    query = query.order('created_at', { ascending: true })
  } else if (status === 'resolved' && hasHandoff) {
    query = query.order('resolved_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })
  } else {
    query = query.order('created_at', { ascending: false })
  }
  query = query.order('id', { ascending: true })

  const count = (extra?: (q: any) => any) => {
    let q = mine(supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('organization_id', orgId))
    if (extra) q = extra(q)
    return q
  }
  const open = (q: any) => q.eq('status', 'open')
  const [list, total, openCount, resolved, waiting, urgent, mineCount, unassigned, solvedToday] = await Promise.all([
    query.range(offset, offset + limit - 1),
    count(),
    count(open),
    count((q) => q.eq('status', 'resolved')),
    hasHandoff ? count((q) => open(q).is('first_reply_at', null)) : Promise.resolve({ count: 0 }),
    hasHandoff ? count((q) => open(q).eq('priority', 'urgent')) : Promise.resolve({ count: 0 }),
    count((q) => open(q).eq('assigned_to', user.id)),
    own ? Promise.resolve({ count: 0 }) : count((q) => open(q).is('assigned_to', null)),
    count((q) => q.eq('status', 'resolved').gte(hasHandoff ? 'resolved_at' : 'updated_at', todayStart())),
  ])
  if (list.error) throw list.error
  const tickets = (list.data || []).map(oneContact)
  const result: Record<string, any> = {
    success: true,
    tickets,
    more: Math.max(0, (list.count || 0) - offset - tickets.length),
    matching: list.count || 0,
    counts: {
      total: total.count || 0, open: openCount.count || 0, resolved: resolved.count || 0,
      waiting: waiting.count || 0, urgent: urgent.count || 0, mine: mineCount.count || 0,
      unassigned: unassigned.count || 0, solvedToday: solvedToday.count || 0,
    },
    has: { handoff: hasHandoff, notes: hasFlow },
  }
  if (params.get('meta') === '1') {
    const [team, stages, org] = await Promise.all([
      supabase.from('users').select('*').eq('organization_id', orgId),
      supabase.from('pipeline_stages').select('id, name, position').eq('organization_id', orgId).order('position'),
      supabase.from('organizations').select('*').eq('id', orgId).maybeSingle(),
    ])
    // "Make a deal" only while the Sales Pipeline add-on is switched on
    result.pipeline = isConnectorOn(org.data, 'pipeline')
    // View-only people cannot reply, so tickets are not given to them
    result.team = (team.data || []).map((u: any) => ({ id: u.id, name: u.full_name || u.email, canReply: !(String(u.role || '').toLowerCase() === 'viewer' || u.read_only === true) }))
    result.stages = stages.data || []
    result.can = { assign: can(user, 'records.assign'), write: can(user, 'records.write'), seeAll: !own }
    result.me = user.id
  }
  return NextResponse.json(result)
}

async function oneTicket(supabase: any, orgId: string, user: any, id: string | null) {
  if (!isUuid(id)) return NextResponse.json({ error: 'Choose a ticket.' }, { status: 400 })
  const extras = await ticketExtras(supabase, orgId)
  const { data, error } = await supabase.from('tickets').select(`${TICKET_BASE}, ${extras ? `${extras}, ` : ''}${CONTACT}`).eq('organization_id', orgId).eq('id', id).maybeSingle()
  if (error) throw error
  if (!data || (!canSeeAllChats(user) && data.assigned_to !== user.id)) return NextResponse.json({ error: 'That ticket is not there any more, or it is not yours.' }, { status: 404 })
  const ticket = oneContact(data)
  // The customer's booking / bill / order / deal from the business apps in use (the app's ticket page shows them)
  const customer = await ticketCustomer(supabase, user, ticket).catch(() => null)
  return NextResponse.json({ success: true, ticket, customer })
}

/** Raise a ticket from a chat: { organizationId, conversationId, subject, priority?, assignedTo? } */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const orgId = body?.organizationId
    if (!isUuid(orgId)) return NextResponse.json({ error: 'Missing organizationId' }, { status: 400 })
    const auth = await verifyOrgAccess(request, orgId, { permission: 'records.write' })
    if (!auth.authorized) return NextResponse.json({ error: auth.error }, { status: auth.status })
    if (!isUuid(body?.conversationId)) return NextResponse.json({ error: 'Open a chat first.' }, { status: 400 })
    const subject = cleanTicketSubject(body?.subject)
    if ('error' in subject) return NextResponse.json({ error: subject.error, field: 'subject' }, { status: 400 })
    const assignedTo = isUuid(body?.assignedTo) ? body.assignedTo : null
    if (assignedTo && assignedTo !== auth.user.id && !can(auth.user, 'records.assign')) {
      return NextResponse.json({ error: describeDenied('records.assign') }, { status: 403 })
    }
    const supabase = getSupabaseClient()
    if (assignedTo) {
      const refusal = await refuseAssignee(supabase, orgId, assignedTo)
      if (refusal) return NextResponse.json({ error: refusal }, { status: 400 })
    }
    // Someone who only sees their own chats can raise a ticket only on a chat they can see
    if (!canSeeAllChats(auth.user)) {
      const { data: chat } = await supabase.from('conversations').select('assigned_to').eq('id', body.conversationId).eq('organization_id', orgId).maybeSingle()
      if (chat && chat.assigned_to && chat.assigned_to !== auth.user.id) return NextResponse.json({ error: 'This chat is not yours.' }, { status: 403 })
    }
    const result = await raiseTicket(supabase, {
      organizationId: orgId, conversationId: body.conversationId, subject: subject.subject,
      priority: readPriority(body?.priority) || 'normal', assignedTo, byUserId: auth.user.id, keepIfNoOwner: !canSeeAllChats(auth.user),
    })
    if (result.error) return NextResponse.json({ error: result.error }, { status: result.status || 400 })
    return NextResponse.json({ success: true, ticket: result.ticket, existing: result.existing === true })
  } catch (error: any) {
    console.error('[API] Raise ticket error:', error)
    return NextResponse.json({ error: 'The ticket could not be saved. Try again.' }, { status: 500 })
  }
}

/** A ticket goes only to someone in the team who can reply. */
async function refuseAssignee(supabase: any, orgId: string, userId: string): Promise<string | null> {
  const { data: person } = await supabase.from('users').select('*').eq('id', userId).eq('organization_id', orgId).maybeSingle()
  if (!person) return 'That person is not in your team.'
  if (String(person.role || '').toLowerCase() === 'viewer' || person.read_only === true) return `${person.full_name || 'This person'} can only view, so they cannot reply to this customer.`
  return null
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null)
    const ticketId = body?.ticketId
    const status = body?.status === undefined ? undefined : body.status === 'open' || body.status === 'resolved' ? body.status : 'bad'
    const changesAssignee = body !== null && typeof body === 'object' && 'assignedTo' in body
    const assignedTo = changesAssignee ? (body.assignedTo || null) : undefined
    const priority = body?.priority === undefined ? undefined : readPriority(body.priority)

    if (!ticketId || (status === undefined && !changesAssignee && priority === undefined)) {
      return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 })
    }
    if (status === 'bad') return NextResponse.json({ error: 'Status must be open or resolved.' }, { status: 400 })
    if (priority === null) return NextResponse.json({ error: 'Priority must be normal or urgent.' }, { status: 400 })
    if (assignedTo && !isUuid(assignedTo)) {
      return NextResponse.json({ error: 'Invalid assignedTo' }, { status: 400 })
    }

    // Read-only accounts cannot change tickets; assigned-only accounts can change their own
    const recordResult = await verifyRecordAccess(request, 'tickets', ticketId, {
      permission: 'records.write',
      assignedColumn: 'assigned_to',
    })
    if (!recordResult.authorized) {
      return NextResponse.json({ error: recordResult.error }, { status: recordResult.status })
    }

    const supabase = getSupabaseClient()
    const { data: current } = await supabase.from('tickets').select('*').eq('id', ticketId).maybeSingle()
    if (!current) return NextResponse.json({ error: 'That ticket is not there any more.' }, { status: 404 })

    // Giving work to someone is for admins and managers; anyone may take a ticket nobody has
    if (changesAssignee && !can(recordResult.user, 'records.assign')) {
      const takingIt = assignedTo === recordResult.user?.id && canTake(current, recordResult.user?.id)
      if (!takingIt) return NextResponse.json({ error: describeDenied('records.assign') }, { status: 403 })
    }
    if (assignedTo) {
      const refusal = await refuseAssignee(supabase, current.organization_id, assignedTo)
      if (refusal) return NextResponse.json({ error: refusal }, { status: 400 })
    }

    const now = new Date().toISOString()
    const update: Record<string, any> = { updated_at: now }
    if (changesAssignee) update.assigned_to = assignedTo
    if (priority) update.priority = priority
    if (status === 'resolved') {
      update.status = 'resolved'
      update.resolved_at = now
      update.resolved_by = recordResult.user?.id || null
      update.resolution_note = cleanTicketNote(body?.note)
    } else if (status === 'open') {
      update.status = 'open'
      update.resolved_at = null
      update.resolved_by = null
    }

    const { data, error } = await updateTicket(supabase, ticketId, update)
    if (error) throw error

    // Solved: the AI answers this chat again when it was paused for the ticket (Settings → Chat and tickets)
    let aiBackOn = false
    if (status === 'resolved' && current.status !== 'resolved' && data) aiBackOn = await afterTicketResolved(supabase, data).catch(() => false)

    // Tell the person it was given to (not when they took it themselves)
    if (changesAssignee && assignedTo && assignedTo !== current.assigned_to && data?.organization_id) {
      await sendPush(supabase, { organizationId: data.organization_id, userIds: [assignedTo], exceptUserId: recordResult.user?.id }, { kind: 'ticket', title: 'Ticket given to you', body: data.subject || 'Open it to see the details', open: 'tickets', tag: `ticket:${data.id}` }).catch(() => null)
    }

    return NextResponse.json({ success: true, ticket: data, aiBackOn })
  } catch (error: any) {
    console.error('[API] Update ticket error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to update ticket' },
      { status: 500 }
    )
  }
}
