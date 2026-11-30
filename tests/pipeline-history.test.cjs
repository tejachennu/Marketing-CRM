require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { salonDb } = require('./salon-fake-db.cjs')

const H = require('../lib/pipeline/history.ts')
const S = require('../lib/pipeline/store.ts')

// Past deals with their real dates (owner, 30 Nov 2026: "add historical data to the sales pipeline").

const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CONTACT = 'eeeeeeee-0000-4000-8000-000000000001'
const STAGE = '5ea9e000-0000-4000-8000-000000000001'
const now = Date.parse('2026-11-30T10:00:00+05:30')

test('Days in the past become moments: noon that day, now for today, nothing in the future', () => {
  assert.equal(H.pastMoment('2026-10-05', now), '2026-10-05T06:30:00.000Z')
  assert.equal(H.pastMoment('2026-10-05T15:30', now), '2026-10-05T10:00:00.000Z')
  assert.equal(H.pastMoment('2026-11-30', now), new Date(now).toISOString(), 'today = now')
  assert.equal(H.pastMoment('2026-11-30T18:00', now), new Date(now).toISOString(), 'later today = now')
  assert.equal(H.pastMoment('2026-12-01', now), null)
  assert.equal(H.pastMoment('1999-12-31', now), null)
  assert.equal(H.pastMoment('2026-02-30', now), null)
  assert.equal(H.pastMoment('5 Oct', now), null)
  assert.equal(H.niceDay('2026-10-05'), new Date('2026-10-05T12:00:00+05:30').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }))
})

test('Closing day: blank is now, never before it came in', () => {
  assert.deepEqual(H.closedMoment('', '2026-10-01T06:30:00.000Z', now), { at: new Date(now).toISOString() })
  assert.deepEqual(H.closedMoment('2026-10-20', '2026-10-01T06:30:00.000Z', now), { at: '2026-10-20T06:30:00.000Z' })
  assert.match(H.closedMoment('2026-09-20', '2026-10-01T06:30:00.000Z', now).error, /cannot close before it came in/)
  // The same day, but it came in later that day: closed just after
  assert.deepEqual(H.closedMoment('2026-10-01', '2026-10-01T11:00:00.000Z', now), { at: '2026-10-01T11:00:00.000Z' })
  assert.match(H.closedMoment('2027-01-01', null, now).error, /today or a day before/)
})

test('An old deal from the New deal form', () => {
  assert.deepEqual(H.cleanPastDeal({ came_in_on: '2026-09-02' }, now).value, { createdAt: '2026-09-02T06:30:00.000Z', status: 'active', closedAt: null, reason: null })
  assert.deepEqual(H.cleanPastDeal({ came_in_on: '2026-09-02', outcome: 'won', closed_on: '2026-09-15' }, now).value,
    { createdAt: '2026-09-02T06:30:00.000Z', status: 'won', closedAt: '2026-09-15T06:30:00.000Z', reason: null })
  assert.equal(H.cleanPastDeal({ outcome: 'lost', closed_on: '2026-09-15' }, now).field, 'reason')
  assert.equal(H.cleanPastDeal({ came_in_on: '2027-01-01' }, now).field, 'came_in_on')
  assert.equal(H.cleanPastDeal({ came_in_on: '2026-09-20', outcome: 'won', closed_on: '2026-09-15' }, now).field, 'closed_on')
})

test('Month by month: back to the first deal, quiet months kept, won and lost by the day they closed', () => {
  const leads = [
    { created_at: '2026-08-10T06:30:00Z', status: 'won', won_at: '2026-09-15T06:30:00Z', value: 18000 },
    { created_at: '2026-09-01T06:30:00Z', status: 'won', won_at: '2026-09-20T06:30:00Z', value: '2000' },
    { created_at: '2026-09-05T06:30:00Z', status: 'lost', lost_at: '2026-11-02T06:30:00Z', value: 5000 },
    { created_at: '2026-11-29T20:00:00Z', status: 'active', value: 100 },
  ]
  const rows = H.monthlyHistory(leads, now)
  assert.deepEqual(rows.map((r) => r.month), ['2026-08', '2026-09', '2026-10', '2026-11'])
  const [aug, sep, oct, nov] = rows
  assert.deepEqual([aug.created, aug.won], [1, 0])
  assert.deepEqual([sep.created, sep.won, sep.wonValue, sep.winRate], [2, 2, 20000, 100])
  assert.deepEqual([oct.created, oct.won, oct.lost, oct.winRate], [0, 0, 0, null], 'a quiet month stays')
  assert.deepEqual([nov.created, nov.lost, nov.winRate], [1, 1, 0], '29 Nov 8 pm UTC is 30 Nov in India, still November')
  assert.equal(nov.label, 'Nov 2026')
  assert.equal(H.monthlyHistory([], now).length, 1, 'no deals: this month only')
  assert.equal(H.monthlyHistory([{ created_at: '2015-01-01T00:00:00Z', status: 'active' }], now, 60).length, 60, 'at most 60 months back')
})

const seed = () => salonDb({
  users: [{ id: ME, organization_id: ORG }],
  contacts: [{ id: CONTACT, organization_id: ORG, first_name: 'Asha' }],
  pipeline_stages: [{ id: STAGE, organization_id: ORG, name: 'New lead', position: 1 }],
  leads: [], lead_activities: [],
})
const actor = (db) => ({ db, organizationId: ORG, userId: ME, seeAll: true, canAssign: true })

test('Adding an old won deal by hand: its dates, its history on those days, no "new deal" pop-up', async () => {
  const db = seed()
  const past = H.cleanPastDeal({ came_in_on: '2026-09-02', outcome: 'won', closed_on: '2026-09-15' }, now).value
  const { lead } = await S.createLead(actor(db), { title: 'Logo', value: 4000, contactId: CONTACT }, undefined, past)
  assert.equal(lead.status, 'won')
  assert.equal(lead.created_at, '2026-09-02T06:30:00.000Z')
  assert.equal(lead.won_at, '2026-09-15T06:30:00.000Z')
  assert.equal(lead.next_follow_up_at, null)
  const history = db.tables.lead_activities.map((a) => [a.activity_type, a.created_at])
  assert.deepEqual(history, [['creation', '2026-09-02T06:30:00.000Z'], ['status_change', '2026-09-15T06:30:00.000Z']])
  assert.match(db.tables.lead_activities[0].content, /^Deal added \(came in on 2 Sep/)
})

test('Closing on an earlier day, and changing the day a deal came in', async () => {
  const db = seed()
  db.tables.leads.push({ id: 'dddddddd-0000-4000-8000-000000000001', organization_id: ORG, title: 'Shirts', status: 'active', created_at: '2026-11-20T06:30:00.000Z', assigned_to: ME, contact_id: CONTACT })
  const lead = db.tables.leads[0]
  const names = new Map()
  // Won before it came in: refused with a plain reason
  const early = await S.updateLead(actor(db), lead, { status: 'won', closedOn: '2026-11-01' }, names, names)
  assert.equal(early.field, 'closed_on')
  // Move the day it came in back, and close it on a past day, in one change
  const both = await S.updateLead(actor(db), lead, { status: 'won', closedOn: '2026-11-01', cameInOn: '2026-10-15' }, names, names)
  assert.equal(both.lead.created_at, '2026-10-15T06:30:00.000Z')
  assert.equal(both.lead.won_at, '2026-11-01T06:30:00.000Z')
  assert.ok(db.tables.lead_activities.some((a) => /^Won on 1 Nov/.test(a.content)))
  assert.ok(db.tables.lead_activities.some((a) => /^Came in on 15 Oct/.test(a.content)))
  // Staying won: it cannot come in after the day it closed
  const late = await S.updateLead(actor(db), db.tables.leads[0], { cameInOn: '2026-11-10' }, names, names)
  assert.equal(late.field, 'came_in_on')
})
