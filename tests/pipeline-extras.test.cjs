require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { salonDb } = require('./salon-fake-db.cjs')

const X = require('../lib/pipeline/extras-rules.ts')
const S = require('../lib/pipeline/extras-store.ts')

// Sales Pipeline extras (owner, 30 Nov 2026): products and quotes on a deal, and tasks with reminders.

const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const RAVI = 'bbbbbbbb-0000-4000-8000-000000000002'
const LEAD = 'dddddddd-0000-4000-8000-000000000001'
const CONTACT = 'eeeeeeee-0000-4000-8000-000000000001'
const actor = (db, extra = {}) => ({ db, organizationId: ORG, userId: ME, seeAll: true, canAssign: true, ...extra })
const noSetup = { ensure: async () => false }

const seed = (extra = {}) => salonDb({
  organizations: [{ id: ORG, name: 'Magnetora AI', contact_phone: '+919876543210', shop_invoice: { gstin: '36ABCDE1234F1Z5', legalName: 'Magnetora AI Solutions' } }],
  users: [{ id: ME, organization_id: ORG, full_name: 'Teja' }, { id: RAVI, organization_id: ORG, full_name: 'Ravi' }],
  contacts: [{ id: CONTACT, organization_id: ORG, first_name: 'Asha', last_name: 'Rao', phone_number: '919812345678', company: 'Rao Textiles' }],
  leads: [{ id: LEAD, organization_id: ORG, title: 'Website + ads', status: 'active', assigned_to: ME, contact_id: CONTACT, value: 5000 }],
  lead_activities: [], lead_items: [], lead_quotes: [], lead_tasks: [], salon_settings: [],
  ...extra,
})

test('Set-up: lock and migration file', () => {
  assert.equal(S.PIPELINE_EXTRAS_LOCK, 724519048)
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261221_pipeline_products_tasks.sql'), 'utf8'), S.PIPELINE_EXTRAS_SQL)
  assert.match(S.PIPELINE_EXTRAS_SQL, /ENABLE ROW LEVEL SECURITY/)
})

test('Lines: checked one by one, with plain errors', () => {
  const ok = X.cleanItem({ name: '  Website   design ', quantity: '2', price: '₹12,500', discount_percent: '10', gst_rate: 18 })
  assert.deepEqual(ok.value, { name: 'Website design', quantity: 2, price: 12500, discount_percent: 10, gst_rate: 18, product_id: null, source: null })
  assert.equal(X.cleanItem({ name: 'x' }).value.quantity, 1, 'no count = 1')
  assert.match(X.cleanItem({ name: '' }, 1).error, /^Line 2: write what it is/)
  assert.match(X.cleanItem({ name: 'x', quantity: 0 }).error, /more than 0/)
  assert.match(X.cleanItem({ name: 'x', price: 'abc' }).error, /price as a number/)
  assert.match(X.cleanItem({ name: 'x', discount_percent: 120 }).error, /between 0 and 100/)
  assert.match(X.cleanItem({ name: 'x', gst_rate: 7 }).error, /GST rate/)
  // A catalog id is kept only with a known source
  assert.equal(X.cleanItem({ name: 'x', product_id: LEAD, source: 'product' }).value.product_id, LEAD)
  assert.equal(X.cleanItem({ name: 'x', product_id: LEAD, source: 'other' }).value.product_id, null)
  assert.match(X.cleanItems('nope').error, /list/)
  assert.match(X.cleanItems(Array.from({ length: 51 }, () => ({ name: 'x' }))).error, /up to 50/)
})

test('Amounts: GST inside the price or added on top; discount first', () => {
  // ₹1,180 with 18% GST inside = ₹1,000 + ₹180
  assert.deepEqual(X.lineAmounts({ quantity: 1, price: 1180, discount_percent: 0, gst_rate: 18 }, true), { gross: 1180, discount: 0, taxable: 1000, gst: 180, total: 1180 })
  // ₹1,000 + 18% on top = ₹1,180
  assert.deepEqual(X.lineAmounts({ quantity: 1, price: 1000, discount_percent: 0, gst_rate: 18 }, false), { gross: 1000, discount: 0, taxable: 1000, gst: 180, total: 1180 })
  // 2 × ₹500, 10% off, 5% on top
  assert.deepEqual(X.lineAmounts({ quantity: 2, price: 500, discount_percent: 10, gst_rate: 5 }, false), { gross: 1000, discount: 100, taxable: 900, gst: 45, total: 945 })
  const totals = X.itemTotals([
    { quantity: 1, price: 1000, discount_percent: 0, gst_rate: 18 },
    { quantity: 3, price: 200, discount_percent: 0, gst_rate: 5 },
    { quantity: 1, price: 300, discount_percent: 0, gst_rate: 0 },
  ], false)
  assert.equal(totals.total, 1000 + 180 + 600 + 30 + 300)
  assert.deepEqual(totals.gstByRate, [{ rate: 5, taxable: 600, gst: 30 }, { rate: 18, taxable: 1000, gst: 180 }])
  assert.equal(X.itemsSummary([{ name: 'Logo', quantity: 2 }]), '2 × Logo')
  assert.equal(X.itemsSummary([{ name: 'A', quantity: 1 }, { name: 'B', quantity: 1 }, { name: 'C', quantity: 1 }]), '3 items: A, B…')
})

test('Quotes: numbers, valid days, states, answers, links and the message', () => {
  assert.equal(X.quoteNumber(7), 'Q-0007')
  const now = Date.parse('2026-11-30T10:00:00+05:30')
  assert.deepEqual(X.cleanQuoteInput({}, now).value, { validUntil: '2026-12-15', note: null })
  assert.equal(X.cleanQuoteInput({ validDays: 0 }, now).field, 'validDays')
  assert.equal(X.cleanQuoteInput({ validDays: 7, note: ' 50% advance ' }, now).value.note, '50% advance')
  assert.equal(X.quoteState({ status: 'sent', valid_until: '2026-11-29' }, now), 'expired')
  assert.equal(X.quoteState({ status: 'sent', valid_until: '2026-11-30' }, now), 'sent', 'good through its last day')
  assert.equal(X.quoteState({ status: 'accepted', valid_until: '2026-11-01' }, now), 'accepted')
  assert.deepEqual(X.cleanAnswer({ answer: 'accept', note: ' ok ' }).value, { answer: 'accepted', note: 'ok' })
  assert.match(X.cleanAnswer({ answer: 'maybe' }).error, /accept or decline/)
  assert.equal(X.isQuoteToken('short'), false)
  assert.equal(X.isQuoteToken(S.newQuoteToken()), true)
  const text = X.quoteMessage({ customer: 'Asha Rao', business: 'Magnetora AI', number: 'Q-0001', total: '₹1,180', link: 'https://x/q/abc', validUntil: '2026-12-15' })
  assert.match(text, /^Hello Asha, here is your quote Q-0001 from Magnetora AI for ₹1,180\. It is valid till 15 Dec\./)
  assert.match(text, /https:\/\/x\/q\/abc$/)
})

test('Tasks: checked, India time, groups, and the reminder window', () => {
  const now = Date.parse('2026-11-30T10:00:00+05:30')
  assert.equal(X.cleanTask({}).field, 'title')
  assert.deepEqual(X.cleanTask({ title: ' Call  about price ', due_at: '2026-12-01T11:00' }, false, now).value, { title: 'Call about price', kind: 'todo', due_at: '2026-12-01T05:30:00.000Z' })
  assert.equal(X.cleanTask({ title: 'x', kind: 'dance' }).field, 'kind')
  assert.equal(X.cleanTask({ title: 'x', due_at: 'soon' }).field, 'due_at')
  assert.deepEqual(X.cleanTask({ done: true }, true).value, {}, 'a change sends only what it changes')
  assert.equal(X.cleanTask({ assigned_to: 'me' }, true).field, 'assigned_to')
  assert.equal(X.taskState({ due_at: '2026-11-29T12:00:00+05:30' }, now), 'overdue')
  assert.equal(X.taskState({ due_at: '2026-11-30T18:00:00+05:30' }, now), 'today')
  assert.equal(X.taskState({ due_at: '2026-12-01T09:00:00+05:30' }, now), 'tomorrow')
  assert.equal(X.taskState({ due_at: null }, now), 'none')
  assert.equal(X.taskState({ due_at: '2026-11-29T12:00:00+05:30', done_at: 'x' }, now), 'done')
  const due = X.tasksDueNow([
    { id: 'a', due_at: new Date(now - 5 * 60e3).toISOString() },
    { id: 'b', due_at: new Date(now - 30 * 60e3).toISOString() },
    { id: 'c', due_at: new Date(now + 10 * 60e3).toISOString() },
    { id: 'd', due_at: new Date(now - 60e3).toISOString(), done_at: 'x' },
  ], now)
  assert.deepEqual(due.map((t) => t.id), ['a'])
})

test('Products: saved lines replace the old ones, the deal value follows, the history says so', async () => {
  const db = seed({ lead_items: [{ id: 'old1', organization_id: ORG, lead_id: LEAD, name: 'Old', quantity: 1, price: 1, discount_percent: 0, gst_rate: 0, position: 0 }] })
  const lead = db.tables.leads[0]
  const result = await S.saveItems(actor(db), lead, [
    { name: 'Website', quantity: 1, price: 20000, discount_percent: 0, gst_rate: 18, product_id: null, source: null },
    { name: 'Ads setup', quantity: 2, price: 2500, discount_percent: 10, gst_rate: 18, product_id: null, source: null },
  ], { pricesIncludeGst: false, setValue: true, currency: 'INR' })
  assert.deepEqual(db.tables.lead_items.map((i) => i.name), ['Website', 'Ads setup'], 'the old line is gone')
  assert.equal(result.totals.total, 20000 * 1.18 + 4500 * 1.18)
  assert.equal(db.tables.leads[0].value, result.totals.total)
  assert.equal(db.tables.leads[0].prices_include_gst, false)
  assert.match(db.tables.lead_activities.at(-1).content, /^Products: 2 items: Website, Ads setup · ₹28,910 with GST$/)
  // Without "use the total", the value stays
  await S.saveItems(actor(db), db.tables.leads[0], [{ name: 'Logo', quantity: 1, price: 999, discount_percent: 0, gst_rate: 0, product_id: null, source: null }], { pricesIncludeGst: true, setValue: false, currency: 'INR' })
  assert.equal(db.tables.leads[0].value, result.totals.total)
  assert.deepEqual((await S.loadItems(db, ORG, LEAD)).map((i) => i.name), ['Logo'])
})

test('Quotes: numbered per workspace, a copy of the lines, answered once, opened noted once', async () => {
  const db = seed()
  const lead = db.tables.leads[0]
  const none = await S.createQuote(actor(db), lead, { validUntil: '2026-12-15', note: null }, { organization: db.tables.organizations[0], currency: 'INR' })
  assert.match(none.error, /Add products/)

  await S.saveItems(actor(db), lead, [{ name: 'Website', quantity: 1, price: 1180, discount_percent: 0, gst_rate: 18, product_id: null, source: null }], { pricesIncludeGst: true, setValue: true, currency: 'INR' })
  const first = await S.createQuote(actor(db), db.tables.leads[0], { validUntil: '2099-12-15', note: '50% advance' }, { organization: db.tables.organizations[0], currency: 'INR' })
  const second = await S.createQuote(actor(db), db.tables.leads[0], { validUntil: '2099-12-15', note: null }, { organization: db.tables.organizations[0], currency: 'INR' })
  assert.equal(first.quote.number, 'Q-0001')
  assert.equal(second.quote.number, 'Q-0002')
  assert.equal(first.quote.business, 'Magnetora AI')
  const saved = db.tables.lead_quotes[0]
  assert.equal(saved.snapshot.business.gstin, '36ABCDE1234F1Z5')
  assert.equal(saved.snapshot.customer.name, 'Asha Rao')
  assert.equal(saved.snapshot.totals.total, 1180)
  assert.equal(saved.snapshot.lines[0].taxable, 1000)
  assert.equal(saved.token.length >= 20, true)
  const listed = await S.listQuotes(db, ORG, LEAD)
  assert.equal(listed.length, 2)
  assert.equal(listed[0].snapshot, undefined, 'the list does not carry the whole copy')

  // Opened: noted once
  await S.markQuoteViewed(db, saved)
  await S.markQuoteViewed(db, { ...saved, viewed_at: null })
  assert.equal(db.tables.lead_activities.filter((a) => /opened quote Q-0001/.test(a.content)).length, 1)

  // Answered once
  const yes = await S.answerQuote(db, db.tables.lead_quotes[0], 'accepted', 'Please start Monday')
  assert.deepEqual(yes, { status: 'accepted' })
  assert.match(db.tables.lead_activities.at(-1).content, /^Asha Rao accepted quote Q-0001 \(₹1,180\): "Please start Monday"$/)
  const again = await S.answerQuote(db, db.tables.lead_quotes[0], 'declined', null)
  assert.match(again.error, /already accepted/)

  // Withdrawn, and expired ones cannot be answered
  const cancelled = await S.cancelQuote(actor(db), db.tables.lead_quotes[1].id)
  assert.equal(cancelled.quote.status, 'cancelled')
  assert.match((await S.answerQuote(db, db.tables.lead_quotes[1], 'accepted', null)).error, /withdrawn/)
  assert.match((await S.answerQuote(db, { ...db.tables.lead_quotes[1], status: 'sent', valid_until: '2020-01-01' }, 'accepted', null)).error, /expired/)
})

test('Tasks: who gets them, who sees them, done noted in the history', async () => {
  const db = seed()
  const lead = db.tables.leads[0]
  const staff = actor(db, { seeAll: false, canAssign: false })
  const refused = await S.createTask(staff, lead, { title: 'Call', kind: 'call', due_at: null, assigned_to: RAVI })
  assert.match(refused.error, /Only a manager/)
  const mine = await S.createTask(staff, lead, { title: 'Call about price', kind: 'call', due_at: '2026-12-01T05:30:00.000Z' })
  assert.equal(mine.task.assigned_to, ME)
  const forRavi = await S.createTask(actor(db), lead, { title: 'Send brochure', kind: 'whatsapp', due_at: null, assigned_to: RAVI })
  assert.equal(forRavi.task.assigned_to, RAVI)
  const stranger = await S.createTask(actor(db), lead, { title: 'x', assigned_to: 'ffffffff-0000-4000-8000-000000000009' })
  assert.match(stranger.error, /not in this workspace/)
  assert.match(db.tables.lead_activities.find((a) => a.activity_type === 'task').content, /^New task · Call: Call about price · due /)

  // Staff see their own; managers see everyone's
  assert.deepEqual((await S.listTasks(staff, { status: 'open' })).map((t) => t.title), ['Call about price'])
  const all = await S.listTasks(actor(db), { status: 'open' })
  assert.deepEqual(all.map((t) => t.title), ['Call about price', 'Send brochure'], 'with a time first')
  assert.equal(all[0].deal.contact.name, 'Asha Rao')

  // Ravi's task: someone else on the staff (not Ravi, not the maker) cannot tick it; Ravi can
  const other = actor(db, { userId: 'cccccccc-0000-4000-8000-000000000003', seeAll: false, canAssign: false })
  assert.match((await S.updateTask(other, forRavi.task, { done: true })).error, /Only the person/)
  assert.equal(S.mayChangeTask(actor(db, { userId: RAVI, canAssign: false }), forRavi.task), true)
  const done = await S.updateTask(staff, mine.task, { done: true })
  assert.ok(done.task.done_at)
  assert.match(db.tables.lead_activities.at(-1).content, /^Done · Call: Call about price/)
  assert.deepEqual((await S.listTasks(staff, { status: 'open' })).map((t) => t.title), [])
  assert.deepEqual((await S.listTasks(staff, { status: 'done' })).map((t) => t.title), ['Call about price'])
  assert.deepEqual(await S.deleteTask(actor(db), forRavi.task), { ok: true })
})

test('Catalog: shop products and Front Desk services that are on, by name', async () => {
  const db = seed({
    commerce_products: [
      { id: 'p1', organization_id: ORG, name: 'Silk saree', price: 4500, gst_rate: 5, is_available: true },
      { id: 'p2', organization_id: ORG, name: 'Old saree', price: 100, is_available: false },
    ],
    salon_services: [
      { id: 's1', organization_id: ORG, name: 'Saree draping', price: 800, tax_rate: 18, active: true },
      { id: 's2', organization_id: ORG, name: 'Saree pleating', price: 300, tax_rate: 18, active: true, billable: false },
      { id: 's3', organization_id: ORG, name: 'Saree wash', price: 300, tax_rate: 18, active: false },
    ],
  })
  const picks = await S.catalogFor(db, ORG, 'saree')
  assert.deepEqual(picks.map((p) => `${p.source}:${p.name}:${p.gst_rate}`), ['product:Silk saree:5', 'service:Saree draping:18'])
})
