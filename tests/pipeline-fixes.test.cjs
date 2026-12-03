require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { salonDb } = require('./salon-fake-db.cjs')

const R = require('../lib/pipeline/rules.ts')
const S = require('../lib/pipeline/store.ts')
const A = require('../lib/pipeline/auto-deal.ts')

// Sales Pipeline (owner, 29 Nov 2026: "sales pipeline aslu baledu"): the bugs found in a full check, and the new
// "New chats become deals".

const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const RAVI = 'bbbbbbbb-0000-4000-8000-000000000002'
const STAGE = (n) => `5ea9e000-0000-4000-8000-00000000000${n}`
const actor = (db, extra = {}) => ({ db, organizationId: ORG, userId: ME, seeAll: true, canAssign: true, ...extra })

test('Dates: only real calendar days; a follow-up without a zone is India time; numbers and far dates refused', () => {
  assert.equal(R.realDate('2026-02-28'), true)
  assert.equal(R.realDate('2026-02-31'), false)
  assert.equal(R.parseLeadInput({ title: 'x', expected_close_date: '2026-02-31' }).field, 'expected_close_date')
  const now = Date.parse('2026-11-09T11:00:00+05:30')
  assert.equal(R.followUpMoment('2026-11-10T10:30', now), '2026-11-10T05:00:00.000Z', '10:30 am India time, not UTC')
  assert.equal(R.followUpMoment('2026-11-10T10:30:00Z', now), '2026-11-10T10:30:00.000Z')
  assert.equal(R.followUpMoment('2026-11-10', now), '2026-11-10T05:00:00.000Z', 'a day alone = 10:30 am that day')
  assert.equal(R.followUpMoment(5, now), null)
  assert.equal(R.followUpMoment('5', now), null)
  assert.equal(R.followUpMoment('2040-01-01T10:00', now), null)
  assert.match(R.parseLeadInput({ title: 'x', next_follow_up_at: 'soon' }).error, /date and time/)
})

test('"Later today" stays today late in the evening', () => {
  const late = Date.parse('2026-11-09T22:40:00+05:30')
  const at = R.followUpPreset('today', late)
  assert.equal(new Date(Date.parse(at) + 5.5 * 3600e3).toISOString().slice(0, 10), '2026-11-09')
  assert.equal(R.followUpState(at, late), 'today')
  const morning = Date.parse('2026-11-09T09:10:00+05:30')
  assert.equal(R.followUpPreset('today', morning), new Date(Date.parse('2026-11-09T11:30:00+05:30')).toISOString())
})

test('Stages: a failed read never adds a second set; two first visits keep one set', async () => {
  const failing = { from: () => ({ select: () => ({ eq: () => ({ order: () => ({ order: async () => ({ data: null, error: { message: 'timeout' } }) }) }) }), insert: () => { throw new Error('must not insert') } }) }
  await assert.rejects(S.loadStages(failing, ORG), /timeout/)
  const db = salonDb({ pipeline_stages: [] })
  assert.equal((await S.loadStages(db, ORG)).length, 5)
  // Another first visit added its set at the same moment: the extra defaults are removed
  const twice = salonDb({ pipeline_stages: [] })
  const origInsert = twice.from
  let inserted = 0
  twice.from = (table) => {
    const q = origInsert(table)
    if (table !== 'pipeline_stages') return q
    const insert = q.insert.bind(q)
    q.insert = (rows) => { inserted++; twice.tables.pipeline_stages.push(...rows.map((r, i) => ({ ...r, id: `other-${i}`, created_at: '2000-01-01T00:00:00Z' }))); return insert(rows) }
    return q
  }
  const stages = await S.loadStages(twice, ORG)
  assert.equal(inserted, 1)
  assert.equal(stages.length, 5, 'one of each name')
  assert.equal(twice.tables.pipeline_stages.length, 5)
  assert.deepEqual(stages.map((s) => s.id), R.DEFAULT_STAGES.map((_, i) => `other-${i}`), 'the first one made is kept')
})

test('Notes: a note that was not saved is an error, not a quiet success', async () => {
  const db = salonDb({ leads: [{ id: 'l1', organization_id: ORG, status: 'active', assigned_to: ME }], lead_activities: [] })
  const ok = await S.addActivity(actor(db), db.tables.leads[0], { type: 'note', content: 'Called, wants a quote' })
  assert.ok(ok._activityId, 'the saved row comes back')
  const broken = salonDb({ leads: [{ id: 'l1', organization_id: ORG, status: 'active' }] })
  const from = broken.from
  broken.from = (table) => {
    const q = from(table)
    if (table === 'lead_activities') q.insert = () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'denied' } }) }) })
    return q
  }
  await assert.rejects(S.addActivity(actor(broken), broken.tables.leads[0], { type: 'note', content: 'x' }), /could not be saved/)
})

test('Closing a deal with a follow-up in the same change notes no follow-up', async () => {
  const lead = { id: 'l1', organization_id: ORG, status: 'active', assigned_to: ME, next_follow_up_at: null, contact_id: null }
  const db = salonDb({ leads: [lead], lead_activities: [] })
  await S.updateLead(actor(db), lead, { status: 'won', next_follow_up_at: '2026-12-01T05:00:00.000Z' }, new Map(), new Map())
  assert.deepEqual(db.tables.lead_activities.map((a) => a.activity_type), ['status_change'])
  assert.equal(db.tables.leads[0].next_follow_up_at, null)
})

test('Counts are exact (not stopped at 1,000 rows) and match the follow-up states', async () => {
  const now = Date.parse('2026-11-09T11:00:00+05:30')
  const at = (iso) => new Date(Date.parse(iso)).toISOString()
  const db = salonDb({ leads: [
    { id: 'a', organization_id: ORG, status: 'active', next_follow_up_at: at('2026-11-08T10:30:00+05:30') },
    { id: 'b', organization_id: ORG, status: 'active', next_follow_up_at: at('2026-11-09T10:30:00+05:30') },
    { id: 'c', organization_id: ORG, status: 'active', next_follow_up_at: at('2026-11-09T09:00:00+05:30') },
    { id: 'd', organization_id: ORG, status: 'active', next_follow_up_at: at('2026-11-09T18:00:00+05:30') },
    { id: 'e', organization_id: ORG, status: 'active', next_follow_up_at: null },
    { id: 'f', organization_id: ORG, status: 'won', next_follow_up_at: null },
  ] })
  const counts = await S.pipelineCounts(actor(db), now)
  const states = db.tables.leads.filter((l) => l.status === 'active').map((l) => R.followUpState(l.next_follow_up_at, now))
  assert.deepEqual(counts, { open: 5, overdue: states.filter((s) => s === 'overdue').length, today: states.filter((s) => s === 'today').length })
  assert.deepEqual(counts, { open: 5, overdue: 2, today: 2 })
})

test('New chats become deals: settings, the title, one open deal per customer, the chat\'s owner gets it', async () => {
  assert.equal(A.PIPELINE_SETTINGS_LOCK, 724519045)
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261218_pipeline_settings.sql'), 'utf8'), A.PIPELINE_SETTINGS_SQL)
  assert.deepEqual(A.readPipelineSettings(null), { newChatDeal: { on: false, stageId: null }, categories: [] })
  assert.deepEqual(A.readPipelineSettings({ newChatDeal: { on: true, stageId: 'bad' } }), { newChatDeal: { on: true, stageId: null }, categories: [] })
  assert.equal(A.newChatDealTitle('Asha Rao'), 'WhatsApp chat with Asha Rao')
  assert.equal(A.newChatDealTitle('', 'instagram'), 'Instagram chat with a new customer')

  const db = salonDb({
    organizations: [{ id: ORG, pipeline_settings: { newChatDeal: { on: true, stageId: STAGE(2) } }, auto_assign: {}, enabled_connectors: ['salon', 'pipeline'], enable_pipeline: true }],
    pipeline_stages: [{ id: STAGE(1), organization_id: ORG, name: 'New lead', position: 1 }, { id: STAGE(2), organization_id: ORG, name: 'Contacted', position: 2 }],
    users: [{ id: RAVI, organization_id: ORG, role: 'sales_employee', full_name: 'Ravi' }],
    leads: [], lead_activities: [],
    conversations: [{ id: 'chat1', organization_id: ORG, contact_id: 'k1', assigned_to: RAVI }],
  })
  const id = await A.dealForNewChat(db, ORG, db.tables.conversations[0], { first_name: 'Asha', last_name: 'Rao', phone_number: '+919876543210' })
  assert.ok(id)
  const deal = db.tables.leads[0]
  assert.deepEqual([deal.title, deal.pipeline_stage_id, deal.assigned_to, deal.source, deal.status], ['WhatsApp chat with Asha Rao', STAGE(2), RAVI, 'whatsapp', 'active'])
  assert.equal(db.tables.conversations[0].lead_id, id)
  assert.equal(db.tables.lead_activities[0].content, 'Made from a new WhatsApp chat')
  assert.equal(await A.dealForNewChat(db, ORG, db.tables.conversations[0], null), null, 'no second open deal')
  // The add-on switched off: nothing, even with the setting on
  db.tables.organizations[0].enabled_connectors = ['salon']
  db.tables.conversations.push({ id: 'chat0', organization_id: ORG, contact_id: 'k0', assigned_to: null })
  assert.equal(await A.dealForNewChat(db, ORG, db.tables.conversations[1], null), null, 'pipeline off = no deal')
  db.tables.organizations[0].enabled_connectors = ['salon', 'pipeline']
  db.tables.conversations.pop()
  db.tables.organizations[0].pipeline_settings = { newChatDeal: { on: false } }
  db.tables.conversations.push({ id: 'chat2', organization_id: ORG, contact_id: 'k2', assigned_to: null })
  assert.equal(await A.dealForNewChat(db, ORG, db.tables.conversations[1], null), null, 'off = nothing')
  assert.equal(db.tables.leads.length, 1)
})

test('Spreadsheet cells: formulas from WhatsApp names stay text', () => {
  const { csvCell } = R
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"')
  assert.equal(csvCell('+91 98765'), "'+91 98765")
  assert.equal(csvCell('-500'), '-500', 'a negative number stays a number')
  assert.equal(csvCell('Mehta, Exports'), '"Mehta, Exports"')
})
