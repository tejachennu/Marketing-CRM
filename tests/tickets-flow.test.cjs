require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { salonDb } = require('./salon-fake-db.cjs')

const R = require('../lib/tickets/rules.ts')
const S = require('../lib/tickets/store.ts')

// Tickets (owner, 30 Nov 2026: "improve the tickets flow").

const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const RAVI = 'bbbbbbbb-0000-4000-8000-000000000002'
const ASHA = 'bbbbbbbb-0000-4000-8000-000000000003'
const noSetup = { ensure: async () => false }

test('Statuses: the old assistant\'s "active" / "closed" read as open / resolved', () => {
  assert.equal(R.readTicketStatus('active'), 'open')
  assert.equal(R.readTicketStatus('open'), 'open')
  assert.equal(R.readTicketStatus(''), 'open')
  assert.equal(R.readTicketStatus('closed'), 'resolved')
  assert.equal(R.readTicketStatus('RESOLVED'), 'resolved')
  assert.equal(R.readTicketView('waiting'), 'waiting')
  assert.equal(R.readTicketView('nonsense'), 'all')
  assert.equal(R.readPriority('urgent'), 'urgent')
  assert.equal(R.readPriority('high'), 'urgent')
  assert.equal(R.readPriority('medium'), 'normal')
  assert.equal(R.readPriority('soon'), null)
})

test('Notes and subjects are cleaned', () => {
  assert.equal(R.cleanTicketNote('   '), null)
  assert.equal(R.cleanTicketNote('  Sent   a new bill \r\n\n\n\nDone '), 'Sent a new bill \n\nDone')
  assert.equal(R.cleanTicketNote('x'.repeat(900)).length, R.NOTE_MAX)
  assert.match(R.cleanTicketSubject('hi').error, /few words/)
  assert.equal(R.cleanTicketSubject('  Wants a   refund ').subject, 'Wants a refund')
  assert.equal(R.cleanTicketSubject('y'.repeat(200)).subject.length, 120)
})

test('Timing: waiting (red after an hour), replied, solved', () => {
  const now = Date.parse('2026-11-30T12:00:00Z')
  const iso = (msAgo) => new Date(now - msAgo).toISOString()
  assert.deepEqual(R.ticketTiming({ status: 'open', created_at: iso(20_000) }, now), { text: 'Waiting, just came in', late: false })
  assert.deepEqual(R.ticketTiming({ status: 'open', created_at: iso(25 * 60_000) }, now), { text: 'Waiting 25 min', late: false })
  assert.deepEqual(R.ticketTiming({ status: 'open', created_at: iso(3 * 3600_000) }, now), { text: 'Waiting 3 h', late: true })
  assert.deepEqual(R.ticketTiming({ status: 'open', created_at: iso(30 * 3600_000) }, now), { text: 'Waiting 1 day', late: true })
  assert.deepEqual(R.ticketTiming({ status: 'open', created_at: iso(5 * 3600_000), first_reply_at: iso(2 * 3600_000) }, now), { text: 'Replied 2 h ago', late: false })
  assert.deepEqual(R.ticketTiming({ status: 'resolved', created_at: iso(9e7), resolved_at: iso(3 * 86_400_000) }, now), { text: 'Solved 3 days ago', late: false })
  assert.equal(R.shortAgo(59_000), 'just now')
})

test('Customer, channel, next ticket, taking one, a ticket following its chat', () => {
  assert.equal(R.ticketCustomer({ first_name: 'Asha', last_name: 'Rao', phone_number: '919876543210' }), 'Asha Rao')
  assert.equal(R.ticketCustomer({ phone_number: '919876543210' }), '+919876543210')
  assert.equal(R.ticketCustomer({ phone_number: 'ig:1789' }), 'Instagram customer')
  assert.equal(R.ticketCustomer(null), 'A customer')
  assert.equal(R.ticketChannel({ channel: 'instagram' }), 'instagram')
  assert.equal(R.ticketChannel({ contacts: { phone_number: 'ig:55' } }), 'instagram')
  assert.equal(R.ticketChannel({ contacts: { phone_number: '9198' } }), 'whatsapp')
  assert.equal(R.nextTicketId(['a', 'b', 'c'], 'b'), 'c')
  assert.equal(R.nextTicketId(['a', 'b', 'c'], 'c'), 'b')
  assert.equal(R.nextTicketId(['a'], 'a'), null)
  assert.equal(R.canTake({ status: 'open', assigned_to: null }, ME), true)
  assert.equal(R.canTake({ status: 'open', assigned_to: RAVI }, ME), false)
  assert.equal(R.canTake({ status: 'resolved', assigned_to: null }, ME), false)
  assert.equal(R.ticketFollowsChat(null, RAVI), true)
  assert.equal(R.ticketFollowsChat(RAVI, RAVI), true)
  assert.equal(R.ticketFollowsChat(ASHA, RAVI), false, 'given to Asha on purpose: stays')
})

test('Set-up: lock and migration file', () => {
  assert.equal(S.TICKETS_LOCK, 724519046)
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261219_tickets_flow.sql'), 'utf8'), S.TICKETS_SQL)
  assert.match(S.TICKETS_SQL, /SET status = 'open' WHERE status = 'active'/)
  assert.match(S.TICKETS_SQL, /resolution_note/)
})

test('Raising a ticket from a chat: the chat\'s owner gets it; one open ticket per chat', async () => {
  const db = salonDb({
    conversations: [
      { id: 'chat1', organization_id: ORG, contact_id: 'k1', assigned_to: RAVI, channel: 'whatsapp' },
      { id: 'chat2', organization_id: ORG, contact_id: 'k2', assigned_to: null, channel: 'instagram' },
    ],
    tickets: [],
  })
  const first = await S.raiseTicket(db, { organizationId: ORG, conversationId: 'chat1', subject: 'Wants a refund', priority: 'urgent', assignedTo: null, byUserId: ME, keepIfNoOwner: false })
  assert.equal(first.existing, false)
  assert.deepEqual([first.ticket.assigned_to, first.ticket.priority, first.ticket.reason, first.ticket.status, first.ticket.contact_id], [RAVI, 'urgent', 'manual', 'open', 'k1'])
  const again = await S.raiseTicket(db, { organizationId: ORG, conversationId: 'chat1', subject: 'Another thing', priority: 'normal', assignedTo: null, byUserId: ME, keepIfNoOwner: false })
  assert.equal(again.existing, true)
  assert.equal(again.ticket.id, first.ticket.id)
  assert.equal(db.tables.tickets.length, 1)
  // No owner: someone who sees only their own chats keeps it; a manager leaves it for anyone
  const own = await S.raiseTicket(db, { organizationId: ORG, conversationId: 'chat2', subject: 'Size question', priority: 'normal', assignedTo: null, byUserId: ME, keepIfNoOwner: true })
  assert.equal(own.ticket.assigned_to, ME)
  assert.equal(own.ticket.channel, 'instagram')
  const missing = await S.raiseTicket(db, { organizationId: ORG, conversationId: 'nope', subject: 'x y z', priority: 'normal', assignedTo: null, byUserId: ME, keepIfNoOwner: false })
  assert.equal(missing.status, 404)
})

test('A chat given to someone else takes its open ticket along, unless the ticket was given on purpose', async () => {
  const db = salonDb({ tickets: [
    { id: 't1', organization_id: ORG, conversation_id: 'chat1', status: 'open', assigned_to: RAVI },
    { id: 't2', organization_id: ORG, conversation_id: 'chat2', status: 'open', assigned_to: ASHA },
    { id: 't3', organization_id: ORG, conversation_id: 'chat1', status: 'resolved', assigned_to: RAVI },
    { id: 't4', organization_id: ORG, conversation_id: 'chat3', status: 'open', assigned_to: null },
  ] })
  assert.equal(await S.ticketsFollowChat(db, ORG, 'chat1', RAVI, ME), 1)
  assert.equal(await S.ticketsFollowChat(db, ORG, 'chat2', RAVI, ME), 0)
  assert.equal(await S.ticketsFollowChat(db, ORG, 'chat3', null, ME), 1)
  assert.deepEqual(db.tables.tickets.map((t) => t.assigned_to), [ME, ASHA, RAVI, ME])
})

test('A change still saves when the note columns are not there yet', async () => {
  const db = salonDb({ tickets: [{ id: 't1', organization_id: ORG, status: 'open' }] })
  const from = db.from
  let refused = 0
  db.from = (table) => {
    const q = from(table)
    const update = q.update.bind(q)
    q.update = (values) => {
      if ('resolution_note' in values) { refused++; return { eq: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: '42703', message: 'column "resolution_note" does not exist' } }) }) }) } }
      return update(values)
    }
    return q
  }
  const { data, error } = await S.updateTicket(db, 't1', { status: 'resolved', resolution_note: 'Refund given', updated_at: 'now' }, noSetup)
  assert.equal(error, null)
  assert.equal(refused, 1)
  assert.equal(data.status, 'resolved')
  assert.equal(db.tables.tickets[0].resolution_note, undefined)
})

test('Hand-off and flow tickets go to whoever has the chat', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../lib/ai/knowledge-store.ts'), 'utf8')
  assert.match(src, /chatOwner\(db, input\.conversationId\)/)
  assert.match(fs.readFileSync(path.join(__dirname, '../lib/flows/flow-executor.ts'), 'utf8'), /chatOwner\(supabase, conversationId\)/)
  assert.equal(await S.chatOwner(salonDb({ conversations: [{ id: 'c', assigned_to: RAVI }] }), 'c'), RAVI)
  assert.equal(await S.chatOwner(salonDb({ conversations: [] }), 'c'), null)
  assert.equal(await S.chatOwner(salonDb({}), null), null)
})

test('No screen asks for the old "active" / "closed" ticket words', () => {
  for (const file of ['app/api/ai/agent/route.ts', 'app/api/ai/insights/route.ts', 'lib/lead-scoring.ts']) {
    const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
    const ticketLines = src.split('\n').filter((line) => line.includes("from('tickets')"))
    for (const line of ticketLines) assert.doesNotMatch(line, /'active'|'closed'|closed_at/, `${file}: ${line.trim()}`)
  }
})
