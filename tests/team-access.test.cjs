require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const R = require('../lib/rbac.ts')
const T = require('../lib/team-access.ts')
const { salonDb } = require('./salon-fake-db.cjs')

// Team access (owner, 29 Nov 2026: "team management lead assignment and chats all allow or few allow or assign chats"):
// chats and leads apart for each person, chats given from the inbox, and new chats / leads shared out in turn.

const ORG = 'org-1'
const ASHA = '00000000-0000-4000-8000-00000000a001'
const RAVI = '00000000-0000-4000-8000-00000000a002'
const KIRAN = '00000000-0000-4000-8000-00000000a003'
const VIEWER = '00000000-0000-4000-8000-00000000a004'
const team = () => [
  { id: ASHA, organization_id: ORG, full_name: 'Asha', role: 'sales_employee' },
  { id: RAVI, organization_id: ORG, full_name: 'Ravi', role: 'sales_employee' },
  { id: KIRAN, organization_id: ORG, full_name: 'Kiran', role: 'org_manager' },
  { id: VIEWER, organization_id: ORG, full_name: 'Vijay', role: 'viewer' },
]

test('Team access: the columns are added by themselves (lock 724519044), word for word as the migration', () => {
  assert.equal(T.TEAM_ACCESS_LOCK, 724519044)
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261217_team_access.sql'), 'utf8'), T.TEAM_ACCESS_SQL)
  assert.match(T.TEAM_ACCESS_SQL, /see_all_chats BOOLEAN/)
  assert.match(T.TEAM_ACCESS_SQL, /auto_assign_chat_turn BIGINT/)
})

test('Team access: chats and leads are set apart; not set = the older single switch; managers see everything', () => {
  const agent = { role: 'sales_employee' }
  assert.equal(R.canSeeAllChats(agent), false)
  assert.equal(R.canSeeAllChats({ ...agent, see_all: true }), true, 'older switch still counts')
  assert.equal(R.canSeeAllChats({ ...agent, see_all: true, see_all_chats: false }), false, 'the new switch wins')
  assert.equal(R.canSeeAllLeads({ ...agent, see_all_leads: true }), true)
  assert.equal(R.canSeeAllChats({ ...agent, see_all_leads: true }), false, 'leads do not open chats')
  assert.equal(R.canSeeAllChats({ role: 'org_manager', see_all_chats: false }), true)
  assert.equal(R.canSeeAllLeads({ role: 'viewer' }), true)
  assert.equal(R.canSeeAllChats(null), false)
})

test('Auto-share settings: cleaned on read, checked on save', () => {
  assert.deepEqual(T.readAutoAssign(null), { chats: { on: false, members: [] }, leads: { on: false, members: [] } })
  assert.deepEqual(T.readAutoAssign({ chats: { on: true, members: [ASHA, ASHA, 'x'] } }).chats, { on: true, members: [ASHA] })
  assert.equal(T.readAutoAssign({ chats: { on: true, members: [] } }).chats.on, false, 'on with nobody = off')
  const allowed = new Set([ASHA, RAVI])
  assert.match(T.parseAutoAssign({ chats: { on: true, members: [] } }, allowed).error, /at least one person/)
  assert.match(T.parseAutoAssign({ chats: { on: true, members: [VIEWER] } }, allowed).error, /who can reply/)
  assert.deepEqual(T.parseAutoAssign({ chats: { on: true, members: [RAVI, ASHA] }, leads: { on: false } }, allowed).settings, { chats: { on: true, members: [RAVI, ASHA] }, leads: { on: false, members: [] } })
})

test('Auto-share: one by one, skipping people who left', () => {
  const all = new Set([ASHA, RAVI, KIRAN])
  assert.deepEqual(T.nextInTurn([ASHA, RAVI, KIRAN], 0, all), { member: ASHA, next: 1 })
  assert.deepEqual(T.nextInTurn([ASHA, RAVI, KIRAN], 1, all), { member: RAVI, next: 2 })
  assert.deepEqual(T.nextInTurn([ASHA, RAVI, KIRAN], 5, all), { member: KIRAN, next: 6 })
  assert.deepEqual(T.nextInTurn([ASHA, RAVI], 1, new Set([ASHA])), { member: ASHA, next: 2 }, 'Ravi left: Asha takes it')
  assert.equal(T.nextInTurn([ASHA], 0, new Set()), null)
  assert.equal(T.shareSentence('chats', { on: true, members: [ASHA, RAVI, KIRAN] }, new Map([[ASHA, 'Asha'], [RAVI, 'Ravi'], [KIRAN, 'Kiran']])), 'New chats go to Asha, Ravi and Kiran in turn.')
})

test('Auto-share: new chats go to the picked people in turn; view-only people never get one', async () => {
  const db = salonDb({
    users: team(),
    organizations: [{ id: ORG, auto_assign: { chats: { on: true, members: [ASHA, VIEWER, RAVI] } }, auto_assign_chat_turn: 0, auto_assign_lead_turn: 0 }],
    conversations: [1, 2, 3].map((n) => ({ id: `c${n}`, organization_id: ORG, contact_id: `k${n}`, assigned_to: null })),
    leads: [],
  })
  const got = []
  for (const conv of db.tables.conversations) got.push(await T.shareNewChat(db, ORG, { ...conv }))
  assert.deepEqual(got, [ASHA, RAVI, ASHA])
  assert.deepEqual(db.tables.conversations.map((c) => c.assigned_to), [ASHA, RAVI, ASHA])
  assert.equal(db.tables.organizations[0].auto_assign_chat_turn, 3)
})

test('Auto-share: a customer with an open deal goes to the deal owner; a chat that has someone is left alone; off = nothing', async () => {
  const db = salonDb({
    users: team(),
    organizations: [{ id: ORG, auto_assign: { chats: { on: true, members: [ASHA] } }, auto_assign_chat_turn: 0, auto_assign_lead_turn: 0 }],
    conversations: [{ id: 'c1', organization_id: ORG, contact_id: 'k1', assigned_to: null }, { id: 'c2', organization_id: ORG, contact_id: 'k2', assigned_to: KIRAN }],
    leads: [{ id: 'l1', organization_id: ORG, contact_id: 'k1', status: 'active', assigned_to: RAVI }],
  })
  assert.equal(await T.shareNewChat(db, ORG, { ...db.tables.conversations[0] }), RAVI)
  assert.equal(await T.shareNewChat(db, ORG, { ...db.tables.conversations[1] }), KIRAN)
  assert.equal(db.tables.conversations[1].assigned_to, KIRAN)
  db.tables.organizations[0].auto_assign = { chats: { on: false, members: [ASHA] } }
  db.tables.conversations.push({ id: 'c3', organization_id: ORG, contact_id: 'k3', assigned_to: null })
  assert.equal(await T.shareNewChat(db, ORG, { ...db.tables.conversations[2] }), null)
  assert.equal(db.tables.conversations[2].assigned_to, null)
})

test('Auto-share: new leads go to the person who has the customer\'s chat, else the next in turn', async () => {
  const db = salonDb({
    users: team(),
    organizations: [{ id: ORG, auto_assign: { leads: { on: true, members: [RAVI, ASHA] } }, auto_assign_chat_turn: 0, auto_assign_lead_turn: 0 }],
    conversations: [{ id: 'c1', organization_id: ORG, contact_id: 'k1', assigned_to: KIRAN }],
    leads: [],
  })
  assert.equal(await T.personForNewLead(db, ORG, 'k1'), KIRAN)
  assert.equal(await T.personForNewLead(db, ORG, 'k9'), RAVI)
  assert.equal(await T.personForNewLead(db, ORG, 'k8'), ASHA)
  db.tables.organizations[0].auto_assign = {}
  assert.equal(await T.personForNewLead(db, ORG, 'k7'), null)
})
