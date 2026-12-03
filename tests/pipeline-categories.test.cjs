require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { salonDb } = require('./salon-fake-db.cjs')

const C = require('../lib/pipeline/categories.ts')
const S = require('../lib/pipeline/store.ts')
const R = require('../lib/pipeline/rules.ts')
const A = require('../lib/pipeline/auto-deal.ts')

// Deal categories and sub-categories, set up in Settings, for the reports (owner, 3 Dec 2026).

const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CONTACT = 'eeeeeeee-0000-4000-8000-000000000001'
const STAGE = '5ea9e000-0000-4000-8000-000000000001'

const LIST = [
  { id: 'c_bridal', name: 'Bridal', subs: [{ id: 's_makeup', name: 'Makeup' }, { id: 's_hair', name: 'Hair' }] },
  { id: 'c_corp', name: 'Corporate', subs: [] },
]

test('The list is cleaned: names trimmed, repeats and blanks dropped, ids kept or made, limits kept', () => {
  let n = 0
  const random = () => (++n) / 1000
  const out = C.cleanCategories([
    { id: 'c_bridal', name: '  Bridal  ', subs: [{ id: 's_makeup', name: 'Makeup' }, 'Hair', { name: 'makeup' }, { name: '' }] },
    { name: 'bridal' },
    { name: '' },
    { name: 'New one', subs: [] },
    { id: 'c_bridal', name: 'Copy of id' },
    'not an object',
  ], random)
  assert.deepEqual(out.map((c) => c.name), ['Bridal', 'New one', 'Copy of id'])
  assert.equal(out[0].id, 'c_bridal', 'a good id is kept')
  assert.deepEqual(out[0].subs.map((s) => s.name), ['Makeup', 'Hair'], 'same sub name ignoring case kept once')
  assert.equal(out[0].subs[0].id, 's_makeup')
  assert.match(out[0].subs[1].id, /^s_[a-z0-9]{6}$/, 'a new sub gets an id')
  assert.match(out[1].id, /^c_[a-z0-9]{6}$/)
  assert.notEqual(out[2].id, 'c_bridal', 'a repeated id gets a new one')
  assert.equal(C.cleanCategories('nonsense').length, 0)
  const many = C.cleanCategories(Array.from({ length: 40 }, (_, i) => ({ name: `Cat ${i}`, subs: Array.from({ length: 40 }, (_, j) => `Sub ${j}`) })))
  assert.equal(many.length, C.MAX_CATEGORIES)
  assert.equal(many[0].subs.length, C.MAX_SUBS)
  assert.equal(C.cleanCategories([{ name: 'x'.repeat(80) }])[0].name.length, C.MAX_NAME)
})

test('A deal\'s category is checked against the list', () => {
  assert.deepEqual(C.checkDealCategory(LIST, 'c_bridal', 's_hair'), { categoryId: 'c_bridal', subcategoryId: 's_hair' })
  assert.deepEqual(C.checkDealCategory(LIST, 'c_corp', null), { categoryId: 'c_corp', subcategoryId: null })
  assert.deepEqual(C.checkDealCategory(LIST, '', ''), { categoryId: null, subcategoryId: null })
  assert.equal(C.checkDealCategory(LIST, null, 's_hair').field, 'category_id', 'a sub-category needs its category')
  assert.equal(C.checkDealCategory(LIST, 'c_gone', null).field, 'category_id')
  assert.match(C.checkDealCategory(LIST, 'c_corp', 's_hair').error, /not under Corporate/)
  assert.equal(C.categoryLabel(LIST, 'c_bridal', 's_makeup'), 'Bridal · Makeup')
  assert.equal(C.categoryLabel(LIST, 'c_bridal'), 'Bridal')
  assert.equal(C.categoryLabel(LIST, 'c_gone'), 'Removed category')
  assert.equal(C.categoryLabel(LIST, null), '')
})

test('Deal input takes category ids and refuses odd ones', () => {
  const ok = R.parseLeadInput({ title: 'X', category_id: 'c_bridal', subcategory_id: '' })
  assert.equal(ok.value.category_id, 'c_bridal')
  assert.equal(ok.value.subcategory_id, null)
  assert.equal(R.parseLeadInput({ title: 'X', category_id: 'drop table;' }).field, 'category_id')
  assert.equal(R.parseLeadInput({ title: 'X' }).value.category_id, undefined, 'not sent = not changed')
})

test('The settings keep the category list next to "new chats become deals"', () => {
  const s = A.readPipelineSettings({ newChatDeal: { on: true, stageId: STAGE }, categories: LIST })
  assert.equal(s.newChatDeal.on, true)
  assert.deepEqual(s.categories.map((c) => c.name), ['Bridal', 'Corporate'])
  assert.deepEqual(A.readPipelineSettings({}).categories, [])
})

test('The report counts each category and its sub-categories; no category and removed ones last', () => {
  const range = { start: '2026-11-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z' }
  const deals = [
    { status: 'won', value: 50000, category_id: 'c_bridal', subcategory_id: 's_makeup', created_at: '2026-11-02T00:00:00Z', won_at: '2026-11-10T00:00:00Z' },
    { status: 'lost', value: 20000, category_id: 'c_bridal', subcategory_id: 's_hair', created_at: '2026-11-03T00:00:00Z', lost_at: '2026-11-11T00:00:00Z' },
    { status: 'active', value: 30000, category_id: 'c_bridal', subcategory_id: null, created_at: '2026-10-03T00:00:00Z' },
    { status: 'active', value: 5000, category_id: 'c_corp', created_at: '2026-11-05T00:00:00Z' },
    { status: 'active', value: 1000, category_id: null, created_at: '2026-11-06T00:00:00Z' },
    { status: 'won', value: 999, category_id: 'c_gone', created_at: '2026-11-06T00:00:00Z', won_at: '2026-11-07T00:00:00Z' },
    { status: 'won', value: 7777, category_id: 'c_corp', created_at: '2026-09-01T00:00:00Z', won_at: '2026-09-02T00:00:00Z' },
  ]
  const rows = C.categoryReport(deals, LIST, range)
  assert.deepEqual(rows.map((r) => r.name), ['Bridal', 'Corporate', 'Removed category', 'No category'])
  const bridal = rows[0]
  assert.deepEqual([bridal.created, bridal.open, bridal.openValue, bridal.won, bridal.wonValue, bridal.lost, bridal.winRate], [2, 1, 30000, 1, 50000, 1, 50])
  assert.deepEqual(bridal.subs.map((s) => s.name), ['Makeup', 'No sub-category', 'Hair'])
  assert.equal(rows[1].won, 0, 'won outside the range is not counted')
  assert.equal(rows[1].open, 1)
})

const seed = (categories = LIST) => salonDb({
  organizations: [{ id: ORG, pipeline_settings: { categories } }],
  users: [{ id: ME, organization_id: ORG }],
  contacts: [{ id: CONTACT, organization_id: ORG, first_name: 'Asha' }],
  pipeline_stages: [{ id: STAGE, organization_id: ORG, name: 'New lead', position: 1 }],
  leads: [], lead_activities: [],
})
const actor = (db) => ({ db, organizationId: ORG, userId: ME, seeAll: true, canAssign: true })
const names = new Map()

test('A new deal saves its category; a wrong one is refused; none sent = no category columns written', async () => {
  const db = seed()
  const { lead } = await S.createLead(actor(db), { title: 'Wedding', contactId: CONTACT, category_id: 'c_bridal', subcategory_id: 's_makeup', description: 'Three sittings' }, undefined)
  assert.equal(lead.category_id, 'c_bridal')
  assert.equal(lead.subcategory_id, 's_makeup')
  assert.equal(lead.description, 'Three sittings')
  const bad = await S.createLead(actor(db), { title: 'Bad', contactId: CONTACT, category_id: 'c_corp', subcategory_id: 's_hair' }, undefined)
  assert.equal(bad.field, 'subcategory_id')
  const plain = await S.createLead(actor(db), { title: 'Plain', contactId: CONTACT }, undefined)
  assert.equal('category_id' in plain.lead, false)
})

test('Changing the category notes it in the history; a new category drops the old sub-category', async () => {
  const db = seed()
  const { lead } = await S.createLead(actor(db), { title: 'Wedding', contactId: CONTACT, category_id: 'c_bridal', subcategory_id: 's_hair' }, undefined)
  const moved = await S.updateLead(actor(db), db.tables.leads[0], { category_id: 'c_corp' }, names, names)
  assert.equal(moved.lead.category_id, 'c_corp')
  assert.equal(moved.lead.subcategory_id, null, 'Hair is not under Corporate')
  assert.ok(db.tables.lead_activities.some((a) => a.activity_type === 'category' && a.content === 'Category: Corporate'))
  const sub = await S.updateLead(actor(db), db.tables.leads[0], { category_id: 'c_bridal', subcategory_id: 's_makeup' }, names, names)
  assert.equal(sub.lead.subcategory_id, 's_makeup')
  assert.ok(db.tables.lead_activities.some((a) => a.content === 'Category: Bridal · Makeup'))
  const cleared = await S.updateLead(actor(db), db.tables.leads[0], { category_id: null }, names, names)
  assert.equal(cleared.lead.category_id, null)
  assert.ok(db.tables.lead_activities.some((a) => a.content === 'Category removed'))
  const same = await S.updateLead(actor(db), db.tables.leads[0], { category_id: null }, names, names)
  assert.ok(same.lead, 'no change is fine')
  assert.equal(lead.title, 'Wedding')
})

test('The deal list filters by category, sub-category or none', async () => {
  const db = seed()
  await S.createLead(actor(db), { title: 'A', contactId: CONTACT, category_id: 'c_bridal', subcategory_id: 's_hair' }, undefined)
  await S.createLead(actor(db), { title: 'B', contactId: CONTACT, category_id: 'c_bridal' }, undefined)
  await S.createLead(actor(db), { title: 'C', contactId: CONTACT }, undefined)
  const list = async (category) => (await S.listLeads(actor(db), { category }, { limit: 50, offset: 0 })).map((l) => l.title).sort()
  assert.deepEqual(await list('c_bridal'), ['A', 'B'])
  assert.deepEqual(await list('c_bridal:s_hair'), ['A'])
  assert.deepEqual(await list('none'), ['C'])
  assert.deepEqual(await list('bad value!'), ['A', 'B', 'C'], 'an odd value filters nothing')
})
