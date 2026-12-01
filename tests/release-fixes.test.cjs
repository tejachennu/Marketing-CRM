require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { salonDb } = require('./salon-fake-db.cjs')

// Fixes from the release check of 1 Dec 2026 (owner: "check every functionality ... in 10 variations").

const A = require('../lib/salon/actions.ts')
const L = require('../lib/salon/action-log.ts')
const C = require('../lib/salon/customers.ts')
const W = require('../lib/salon/whatsapp.ts')

test('A walk-in visit starts at its length before now, never before midnight India time', () => {
  // 00:15 India time = 18:45 UTC the day before
  const justAfterMidnight = Date.parse('2026-11-30T18:45:00Z')
  assert.equal(A.walkInStart(justAfterMidnight, 30), '2026-11-30T18:30:00.000Z') // 00:00 India time, not 23:45 yesterday
  const midday = Date.parse('2026-12-01T06:30:00Z')
  assert.equal(A.walkInStart(midday, 45), '2026-12-01T05:45:00.000Z')
  assert.equal(A.walkInStart(midday, 0), '2026-12-01T06:30:00.000Z')
  // Just after midnight the visit keeps its full length (it ends a little after now, still today)
  assert.deepEqual(A.walkInTimes(justAfterMidnight, 30), { starts_at: '2026-11-30T18:30:00.000Z', ends_at: '2026-11-30T19:00:00.000Z' })
  assert.deepEqual(A.walkInTimes(midday, 45), { starts_at: '2026-12-01T05:45:00.000Z', ends_at: '2026-12-01T06:30:00.000Z' })
})

test('"Same as last time": services, who did them and how many line up (a card line and a paid line are one service)', () => {
  const visits = C.summarizeVisits([{
    contact_id: 'c1', status: 'paid', issued_at: '2026-11-30T10:00:00Z', total: 900,
    items: [
      { name: 'Facial (membership)', service_id: 's1', staff_id: 't1', quantity: 1 },
      { name: 'Facial', service_id: 's1', staff_id: 't1', quantity: 1 },
      { name: 'Threading', service_id: 's2', staff_id: 't2', quantity: 3 },
      { name: 'Typed item', service_id: null, staff_id: 't3' },
    ],
  }])
  const last = visits.get('c1').last_visit
  assert.deepEqual(last.service_ids, ['s1', 's2'])
  assert.deepEqual(last.staff_ids, ['t1', 't2'])
  assert.deepEqual(last.quantities, [2, 3])
})

test('A booking made with only a phone number never says "Hi Walk-in"', () => {
  const words = W.bookingMessage({ customer_name: 'Walk-in customer', starts_at: '2026-12-02T05:00:00Z', services: [{ name: 'Haircut' }] }, 'Glow', null)
  assert.match(words, /^Hi there, your appointment at Glow/)
  assert.match(W.bookingMessage({ customer_name: 'Asha Rao', starts_at: '2026-12-02T05:00:00Z', services: [] }, null, null), /^Hi Asha,/)
})

test('An action that never finished says so after 3 minutes instead of "still being saved" for ever', async () => {
  const ORG = 'c0ffee00-0000-4000-8000-0000000000cc'
  const db = salonDb({ salon_action_log: [
    { organization_id: ORG, client_ref: 'ref-new-0001', result: null, created_at: new Date(Date.now() - 30_000).toISOString() },
    { organization_id: ORG, client_ref: 'ref-old-0001', result: null, created_at: new Date(Date.now() - 10 * 60_000).toISOString() },
    { organization_id: ORG, client_ref: 'ref-done-001', result: { success: true }, created_at: new Date(Date.now() - 10 * 60_000).toISOString() },
  ] })
  const fresh = await L.claimClientRef(db, ORG, 'ref-new-0001')
  assert.equal(fresh.fresh, false)
  assert.equal(fresh.stale, undefined)
  assert.match(L.unfinishedMessage(fresh), /still being saved/)
  const old = await L.claimClientRef(db, ORG, 'ref-old-0001')
  assert.equal(old.stale, true)
  assert.match(L.unfinishedMessage(old, 'it in Bills or Today'), /did not finish\. Look for it in Bills or Today first/)
  const done = await L.claimClientRef(db, ORG, 'ref-done-001')
  assert.deepEqual(done, { fresh: false, result: { success: true } })
  assert.deepEqual(await L.claimClientRef(db, ORG, 'ref-brand-new'), { fresh: true })
})

test('a new shop order sent twice (lost answer) is made once: the orders route claims the app\'s reference', () => {
  const fs = require('fs')
  const path = require('path')
  const route = fs.readFileSync(path.join(__dirname, '..', 'app/api/commerce/orders/route.ts'), 'utf8')
  assert.match(route, /isClientRef\(body\?\.client_ref\) \? `order:\$\{body\.client_ref\}`/)
  const create = route.slice(route.indexOf("if (action === 'create')"))
  assert.ok(create.indexOf('claimClientRef') < create.indexOf('createManualOrder('), 'claimed before the order is made')
  assert.match(create, /saveClientResult\(supabase, organizationId, clientRef, answer\)/)
  assert.match(create, /releaseClientRef/)
  const app = fs.readFileSync(path.join(__dirname, '..', 'mobile/lib/screens/store/new_order_screen.dart'), 'utf8')
  assert.match(app, /'client_ref': _ref/)
  // Cancelling an order calls off the courier
  assert.match(route, /cancelOpenShipments\(supabase, organizationId, orderId\)/)
})
