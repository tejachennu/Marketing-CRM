require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { salonDb } = require('./salon-fake-db.cjs')

const I = require('../lib/pipeline/import.ts')
const IS = require('../lib/pipeline/import-store.ts')

// Import deals from Excel / CSV (owner, 30 Nov 2026).

const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const RAVI = 'bbbbbbbb-0000-4000-8000-000000000002'
const S1 = '5ea9e000-0000-4000-8000-000000000001'
const S2 = '5ea9e000-0000-4000-8000-000000000002'
const stages = [{ id: S1, name: 'New lead' }, { id: S2, name: 'Proposal sent' }]
const team = [{ id: ME, full_name: 'Teja Chennu', email: 'teja@example.com' }, { id: RAVI, full_name: 'Ravi Kumar', email: 'ravi@example.com' }]
const now = Date.parse('2026-11-30T10:00:00+05:30')
const csvRows = (text) => text.trim().split('\n').map((line) => {
  const cells = []; let cell = ''; let quoted = false
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    else if (ch === ',' && !quoted) { cells.push(cell); cell = '' } else cell += ch
  }
  cells.push(cell)
  return cells
})

test('Headings are found by the words people write, in any order', () => {
  const { map, ignored } = I.mapDealHeadings(['Mobile No', 'Client Name', 'Amount', 'Remarks', 'Zone'])
  assert.deepEqual(map, { phone: 0, name: 1, value: 2, notes: 3 })
  assert.deepEqual(ignored, ['Zone'])
  assert.match(I.checkDealImport([['Deal', 'Amount'], ['x', '1']], { stages, team }).errors[0], /Customer name or Phone/)
})

test('Phones, amounts, dates and sources the way people type them', () => {
  assert.equal(I.sheetPhone('98765 43210'), '+919876543210')
  assert.equal(I.sheetPhone(9876543210), '+919876543210', 'an Excel number cell')
  assert.equal(I.sheetPhone('+971 50 123 4567'), '+971501234567')
  assert.equal(I.sheetPhone('12345'), null)
  assert.equal(I.sheetAmount('₹1,50,000'), 150000)
  assert.equal(I.sheetAmount('1.5 lakh'), 150000)
  assert.equal(I.sheetAmount('2 Cr'), 20000000)
  assert.equal(I.sheetAmount('75k'), 75000)
  assert.equal(I.sheetAmount('85000/-'), 85000)
  assert.equal(I.sheetAmount(''), null)
  assert.ok(Number.isNaN(I.sheetAmount('about 5000')))
  assert.equal(I.sheetDate('05/12/2026'), '2026-12-05', 'day first')
  assert.equal(I.sheetDate('5-12-26'), '2026-12-05')
  assert.equal(I.sheetDate('2026-12-05 3:30 pm'), '2026-12-05T15:30')
  assert.equal(I.sheetDate('5 Dec 2026'), '2026-12-05')
  assert.equal(I.sheetDate('Dec 5, 2026 11:00'), '2026-12-05T11:00')
  assert.equal(I.sheetDate('31/02/2026'), '', 'not a real day')
  assert.equal(I.sheetDate('tomorrow'), '')
  assert.equal(I.sheetDate(null), null)
  // An Excel date cell: days since 1900 (46361 = 5 Dec 2026); a time is the part after the point
  assert.equal(I.sheetDate(46361), '2026-12-05')
  assert.equal(I.sheetDate(46361.625), '2026-12-05T15:00')
  assert.equal(I.sheetSource('Instagram'), 'social_media')
  assert.equal(I.sheetSource('Walk in'), 'walk_in')
  assert.equal(I.sheetSource('Phone call'), 'phone')
  assert.equal(I.sheetSource('Justdial'), 'justdial', 'unknown words are kept')
  assert.equal(I.sheetSource(''), 'other')
  assert.equal(I.findPerson(team, 'RAVI@example.com').id, RAVI)
  assert.equal(I.findPerson(team, 'ravi').id, RAVI, 'a first name only one person has')
  assert.equal(I.findPerson(team, 'Priya'), null)
})

test('The sample sheet reads back as four deals (two from before, with dates); problems are said row by row', () => {
  const sample = I.checkDealImport(csvRows(I.sampleDealsCsv()), { stages, team, now })
  assert.deepEqual(sample.errors, [])
  assert.deepEqual(sample.warnings, [])
  assert.equal(sample.deals.length, 4)
  const [a, b, c, d] = sample.deals
  assert.equal(a.title, '500 shirts order')
  assert.equal(a.contact.phone, '+919876543210')
  assert.equal(a.priority, 'high')
  assert.equal(a.source, 'referral')
  assert.equal(a.stageId, S1)
  assert.equal(a.next_follow_up_at, '2026-12-05T05:30:00.000Z', '11 am India time')
  assert.equal(a.expected_close_date, '2026-12-31')
  assert.equal(b.title, 'Website + ads · Asha Rao', 'no deal name: made from the product and customer')
  assert.equal(b.value, 150000)
  assert.equal(b.stageId, S2)
  assert.equal(c.status, 'won')
  assert.equal(c.next_follow_up_at, null)
  assert.equal(c.createdAt, '2026-09-02T06:30:00.000Z', 'noon India time on the day it came in')
  assert.equal(c.closedAt, '2026-09-15T06:30:00.000Z')
  assert.equal(d.status, 'lost')
  assert.equal(d.reason, 'Price too high')
  assert.equal(a.createdAt, null, 'no date: today')

  const bad = I.checkDealImport([
    ['Name', 'Phone', 'Stage', 'Owner', 'Value', 'Priority'],
    ['Asha', '12345', '', '', '', ''],
    ['', '', '', '', '500', ''],
    ['Kiran', '', 'Hot', 'Priya', 'lots', ''],
    ['Kiran', '', 'Hot', 'Priya', '', 'super'],
  ], { stages, team, now })
  assert.match(bad.errors[0], /^Row 2: "12345" is not a phone number/)
  assert.match(bad.errors[1], /^Row 3: give a customer name or a phone number/)
  assert.match(bad.errors[2], /^Row 4: the value "lots" is not an amount/)
  assert.equal(bad.deals.length, 1)
  assert.equal(bad.deals[0].stageId, null)
  assert.equal(bad.deals[0].ownerId, undefined)
  assert.equal(bad.warnings.length, 3, 'unknown stage, owner and priority are warnings, the row is kept')
})

const seed = () => salonDb({
  organizations: [{ id: ORG, name: 'Shop' }],
  users: team.map((m) => ({ ...m, organization_id: ORG })),
  pipeline_stages: stages.map((s, i) => ({ ...s, organization_id: ORG, position: i + 1 })),
  contacts: [{ id: 'eeeeeeee-0000-4000-8000-000000000001', organization_id: ORG, first_name: 'Rahul', last_name: 'Mehta', phone_number: '+919876543210' }],
  leads: [], lead_activities: [],
})

test('Saving: customers found by phone, the same deal twice skipped, owners as chosen, won deals closed', async () => {
  const db = seed()
  const actor = { db, organizationId: ORG, userId: ME, seeAll: true, canAssign: true }
  const rows = [
    ['Deal', 'Name', 'Phone', 'Stage', 'Owner', 'Value'],
    ['500 shirts', 'Rahul', '9876543210', '', 'Ravi', '85000'],
    ['Website', 'Asha Rao', '9812345678', 'Proposal sent', '', '1.5 lakh'],
    ['Website', 'Asha Rao', '9812345678', 'Proposal sent', '', '1.5 lakh'],
    ['Logo', 'Kavya', '', 'Won', '', '18k'],
  ]
  const check = I.checkDealImport(rows, { stages, team, now })
  const first = await IS.importDeals(actor, check.deals, { defaultStageId: S2, owner: 'none', fileName: 'leads.xlsx' })
  assert.deepEqual(first, { added: 3, skipped: 1, problems: [], closed: 1 }, 'the second Asha row is the same deal')
  const [shirts, website, logo] = db.tables.leads
  assert.equal(shirts.contact_id, 'eeeeeeee-0000-4000-8000-000000000001', 'the saved customer, found by phone')
  assert.equal(shirts.assigned_to, RAVI)
  assert.equal(shirts.pipeline_stage_id, S2, 'no stage: the one picked')
  assert.equal(website.assigned_to, null, 'no owner: as picked')
  assert.equal(website.value, 150000)
  assert.equal(logo.status, 'won')
  assert.ok(logo.won_at)
  assert.equal(db.tables.contacts.length, 3, 'Asha and Kavya added once each')
  assert.equal(db.tables.lead_activities.length, 4, 'three "imported" lines and the won deal\'s "Won"')
  assert.equal(db.tables.lead_activities[0].content, 'Deal imported from a spreadsheet (leads.xlsx)')
  assert.equal(logo.won_lost_reason, undefined)

  // The same sheet again adds nothing twice, closed deals included
  const again = await IS.importDeals(actor, check.deals, { defaultStageId: S1 })
  assert.equal(again.added, 0)
  assert.equal(again.skipped, 4)

  // Someone who cannot give work away owns what they import
  const staff = { ...actor, userId: RAVI, canAssign: false }
  await IS.importDeals(staff, I.checkDealImport([['Name', 'Owner'], ['Gopal', 'Teja Chennu']], { stages, team, now }).deals, { owner: 'none' })
  assert.equal(db.tables.leads.at(-1).assigned_to, RAVI)
})

test('Past deals: real dates, the right history, one deal a month for the same customer', async () => {
  const db = seed()
  const actor = { db, organizationId: ORG, userId: ME, seeAll: true, canAssign: true }
  const rows = [
    ['Deal', 'Name', 'Phone', 'Status', 'Came in on', 'Closed on', 'Lost reason', 'Value', 'Stage'],
    ['Monthly posts', 'Kavya', '9000012345', 'Won', '02/09/2026', '15/09/2026', '', '18000', ''],
    ['Monthly posts', 'Kavya', '9000012345', 'Won', '02/10/2026', '12/10/2026', '', '18000', ''],
    ['Diwali ads', 'Gopal', '9440012345', 'Lost', '10/10/2026', '', 'Price too high', '40000', ''],
    ['Brochure', 'Ravi', '9440099999', 'Open', '05/11/2026', '', '', '5000', 'Proposal sent'],
    ['Odd', 'Hari', '9440088888', 'Won', '20/10/2026', '01/10/2026', '', '', ''],
    ['Future', 'Mani', '9440077777', 'Maybe', '01/01/2031', '01/12/2026', '', '', ''],
  ]
  const check = I.checkDealImport(rows, { stages, team, now })
  assert.deepEqual(check.errors, [])
  assert.deepEqual(check.warnings.map((w) => w.slice(0, 6)), ['Row 6:', 'Row 7:', 'Row 7:', 'Row 7:'])
  assert.match(check.warnings[0], /closed before it came in/)
  assert.match(check.warnings[1], /read as still open/)
  assert.match(check.warnings[2], /in the future/)
  assert.match(check.warnings[3], /not Won or Lost, so it stays open/)
  const [sep, oct, lost, open, odd, future] = check.deals
  assert.equal(lost.closedAt, lost.createdAt, 'no Closed on: the day it came in')
  assert.equal(open.stageId, S2)
  assert.equal(odd.closedAt, odd.createdAt)
  assert.equal(future.createdAt, null)
  assert.equal(future.status, 'active')

  const result = await IS.importDeals(actor, check.deals, { defaultStageId: S1 })
  assert.equal(result.added, 6, 'the same deal name a month later is a new deal')
  assert.equal(result.closed, 4)
  const saved = db.tables.leads
  assert.equal(saved[0].created_at, '2026-09-02T06:30:00.000Z')
  assert.equal(saved[0].won_at, '2026-09-15T06:30:00.000Z')
  assert.equal(saved[2].lost_at, '2026-10-10T06:30:00.000Z')
  assert.equal(saved[2].won_lost_reason, 'Price too high')
  assert.equal(saved[3].status, 'active')
  assert.equal(saved[3].created_at, '2026-11-05T06:30:00.000Z')
  const first = db.tables.lead_activities.filter((a) => a.lead_id === saved[0].id)
  assert.deepEqual(first.map((a) => [a.activity_type, a.content, a.created_at]), [
    ['creation', 'Deal imported from a spreadsheet, came in on 2 Sept 2026', '2026-09-02T06:30:00.000Z'],
    ['status_change', 'Won', '2026-09-15T06:30:00.000Z'],
  ].map(([t, c, at]) => [t, c.replace('Sept', new Date('2026-09-02T12:00:00+05:30').toLocaleDateString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' })), at]))

  // Uploading it again adds nothing
  assert.equal((await IS.importDeals(actor, check.deals, { defaultStageId: S1 })).added, 0)
})
