require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { salonDb } = require('./salon-fake-db.cjs')

const T = require('../lib/pipeline/team-moves.ts')

// The team side of the Sales Pipeline (owner, 30 Nov 2026: "... team members chat assigning"): deals and chats go to
// the same person, many deals given at once, each person's work at a glance.

const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const RAVI = 'bbbbbbbb-0000-4000-8000-000000000002'
const VIEWER = 'bbbbbbbb-0000-4000-8000-000000000003'
const C1 = 'eeeeeeee-0000-4000-8000-000000000001'
const C2 = 'eeeeeeee-0000-4000-8000-000000000002'
const D = (n) => `dddddddd-0000-4000-8000-00000000000${n}`
const now = Date.parse('2026-11-30T10:00:00+05:30')

const seed = () => salonDb({
  users: [
    { id: ME, organization_id: ORG, full_name: 'Teja', role: 'org_admin' },
    { id: RAVI, organization_id: ORG, full_name: 'Ravi Kumar', role: 'sales_employee' },
    { id: VIEWER, organization_id: ORG, full_name: 'Visitor', role: 'viewer' },
  ],
  leads: [
    { id: D(1), organization_id: ORG, contact_id: C1, title: 'Shirts', status: 'active', assigned_to: ME },
    { id: D(2), organization_id: ORG, contact_id: C1, title: 'Caps', status: 'active', assigned_to: null },
    { id: D(3), organization_id: ORG, contact_id: C2, title: 'Logo', status: 'active', assigned_to: RAVI },
    { id: D(4), organization_id: ORG, contact_id: C1, title: 'Old', status: 'won', assigned_to: ME },
  ],
  conversations: [
    { id: 'conv1', organization_id: ORG, contact_id: C1, assigned_to: ME },
    { id: 'conv2', organization_id: ORG, contact_id: C2, assigned_to: null },
  ],
  tickets: [{ id: 't1', organization_id: ORG, conversation_id: 'conv1', status: 'open', assigned_to: ME }],
  lead_activities: [],
})
const manager = (db) => ({ db, organizationId: ORG, userId: ME, seeAll: true, canAssign: true })

test('A deal\'s chat goes to its new owner, with the open ticket; never to someone who can only view', async () => {
  const db = seed()
  assert.equal(await T.chatsFollowDeal(db, ORG, C1, VIEWER), 0)
  assert.equal(db.tables.conversations[0].assigned_to, ME)
  assert.equal(await T.chatsFollowDeal(db, ORG, C1, RAVI), 1)
  assert.equal(db.tables.conversations[0].assigned_to, RAVI)
  assert.equal(db.tables.tickets[0].assigned_to, RAVI, 'the ticket followed the chat')
  assert.equal(await T.chatsFollowDeal(db, ORG, C1, RAVI), 0, 'already theirs')
  assert.equal(await T.chatsFollowDeal(db, ORG, null, RAVI), 0)
})

test('A chat\'s open deals go to its new owner (closed deals stay)', async () => {
  const db = seed()
  assert.equal(await T.dealsFollowChat(db, ORG, C1, RAVI, ME, 'Ravi Kumar'), 2)
  assert.deepEqual(db.tables.leads.map((l) => l.assigned_to), [RAVI, RAVI, RAVI, ME])
  assert.deepEqual(db.tables.lead_activities.map((a) => a.content), ['Given to Ravi Kumar with the chat', 'Given to Ravi Kumar with the chat'])
})

test('Many deals at once: history for each, chats along when asked, nobody allowed, strangers refused', async () => {
  const db = seed()
  const given = await T.giveDeals(manager(db), [D(1), D(2), D(3)], RAVI, { withChat: true })
  assert.deepEqual({ moved: given.moved, chats: given.chats }, { moved: 2, chats: 2 }, 'the Logo deal was already Ravi\'s, but its customer\'s chat (nobody had it) goes to him too')
  assert.equal(db.tables.conversations[0].assigned_to, RAVI)
  assert.equal(db.tables.conversations[1].assigned_to, RAVI)
  assert.equal(db.tables.lead_activities.filter((a) => a.content === 'Given to Ravi Kumar').length, 2)
  const nobody = await T.giveDeals(manager(db), [D(1)], null)
  assert.equal(nobody.moved, 1)
  assert.equal(db.tables.leads[0].assigned_to, null)
  assert.match((await T.giveDeals(manager(db), [D(1)], 'ffffffff-0000-4000-8000-000000000009')).error, /not in this workspace/)
  // Someone who sees only their own deals moves only those
  const own = await T.giveDeals({ ...manager(db), userId: RAVI, seeAll: false }, [D(1), D(3)], ME)
  assert.equal(own.moved, 1)
  assert.equal(db.tables.leads[2].assigned_to, ME)
})

test('Each person\'s work at a glance', () => {
  const at = (s) => new Date(Date.parse(s)).toISOString()
  const board = T.teamBoard({
    team: [{ id: ME, full_name: 'Teja' }, { id: RAVI, full_name: 'Ravi Kumar', role: 'sales_employee' }],
    deals: [
      { assigned_to: ME, status: 'active', value: 1000, next_follow_up_at: at('2026-11-28T10:00:00+05:30'), priority: 'high' },
      { assigned_to: ME, status: 'active', value: '500', next_follow_up_at: at('2026-11-30T17:00:00+05:30') },
      { assigned_to: RAVI, status: 'active', value: 2000 },
      { assigned_to: null, status: 'active', value: 300 },
      { assigned_to: RAVI, status: 'won', value: 9000, won_at: at('2026-11-02T12:00:00+05:30') },
      { assigned_to: RAVI, status: 'won', value: 4000, won_at: at('2026-10-31T12:00:00+05:30') },
      { assigned_to: 'gone', status: 'active', value: 1 },
    ],
    tasks: [
      { assigned_to: RAVI, due_at: at('2026-11-30T20:00:00+05:30') },
      { assigned_to: RAVI, due_at: at('2026-12-01T10:00:00+05:30') },
      { assigned_to: RAVI, due_at: at('2026-11-29T10:00:00+05:30'), done_at: 'x' },
    ],
    chats: [{ assigned_to: ME, unread_count: 2 }, { assigned_to: ME, unread_count: 0 }, { assigned_to: null, unread_count: 1 }],
    now,
  })
  const first = board.people[0]
  const second = board.people.find((p) => p.name === 'Ravi Kumar')
  assert.equal(first.name, 'Teja', 'most follow-ups due first')
  assert.deepEqual([first.open, first.openValue, first.overdue, first.dueToday, first.hot, first.chats, first.unreadChats], [2, 1500, 1, 1, 1, 2, 1])
  assert.deepEqual([second.open, second.wonCount, second.wonValue, second.tasksDue], [1, 1, 9000, 1], 'won this month only, tasks due by today')
  assert.deepEqual([board.none.open, board.none.openValue, board.none.chats, board.none.unreadChats], [1, 300, 1, 1])
  assert.ok(board.people.some((p) => p.name === 'Former teammate'))
})

test('Deals never go to someone who can only look (Viewer, or an agent set to "only look")', async () => {
  const S = require('../lib/pipeline/store.ts')
  const db = seed()
  db.tables.users.push({ id: 'cccccccc-0000-4000-8000-000000000004', organization_id: ORG, full_name: 'Lata', role: 'sales_employee', read_only: true })
  const refused = await T.giveDeals(manager(db), [D(2)], VIEWER)
  assert.match(refused.error, /Visitor can only look/)
  assert.equal(db.tables.leads[1].assigned_to, null, 'nothing moved')
  assert.match(await S.ownerProblem(manager(db), 'cccccccc-0000-4000-8000-000000000004'), /Lata can only look/)
  assert.equal(await S.ownerProblem(manager(db), RAVI), null)
  assert.equal(await S.ownerProblem(manager(db), null), null, 'no owner is always fine')
  assert.match(await S.ownerProblem(manager(db), 'ffffffff-0000-4000-8000-000000000009'), /not in this workspace/)
})

// A lead from Instagram brings its Instagram chat to whoever gets the deal (owner, 3 Dec 2026), even when the WhatsApp
// chat is left where it is.
test('Instagram chats go with a deal given out without its WhatsApp chat', async () => {
  const db = seed()
  db.tables.conversations.push({ id: 'ig1', organization_id: ORG, contact_id: C1, assigned_to: ME, channel: 'instagram' })
  db.tables.conversations.find((c) => c.id === 'conv1').channel = 'whatsapp'
  const moved = await T.chatsFollowDeal(db, ORG, C1, RAVI, { channel: 'instagram' })
  assert.equal(moved, 1)
  assert.equal(db.tables.conversations.find((c) => c.id === 'ig1').assigned_to, RAVI)
  assert.equal(db.tables.conversations.find((c) => c.id === 'conv1').assigned_to, ME, 'the WhatsApp chat stays')
  assert.equal(await T.chatsFollowDeal(db, ORG, C1, VIEWER, { channel: 'instagram' }), 0, 'never to someone who only looks')
})

test('Giving deals in bulk without their chats still moves the Instagram ones', async () => {
  const db = seed()
  db.tables.conversations.push({ id: 'ig2', organization_id: ORG, contact_id: C2, assigned_to: null, channel: 'instagram' })
  db.tables.conversations.find((c) => c.id === 'conv1').channel = 'whatsapp'
  const given = await T.giveDeals(manager(db), [D(1), D(2), D(3)], ME)
  assert.equal(given.chats, 1)
  assert.equal(db.tables.conversations.find((c) => c.id === 'ig2').assigned_to, ME)
  assert.equal(db.tables.conversations.find((c) => c.id === 'conv2').assigned_to, null, 'a WhatsApp chat (no channel = WhatsApp) stays')
})
