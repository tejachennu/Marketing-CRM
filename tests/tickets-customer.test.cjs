require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { salonDb } = require('./salon-fake-db.cjs')

const C = require('../lib/tickets/customer.ts')

// A ticket shows the customer's booking / bill / order / deal from the business apps in use (owner, 1 Dec 2026:
// "tickets for all 3 common, build it in the mobile app").

const ORG = 'c0ffee00-0000-4000-8000-0000000000bb'
const CONTACT = 'cccccccc-0000-4000-8000-000000000001'
const ME = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', role: 'org_admin' }
const RAVI = { id: 'bbbbbbbb-0000-4000-8000-000000000002', role: 'sales_employee', see_all: false }
const NOW = Date.parse('2026-12-01T06:00:00Z')
const hours = (h) => new Date(NOW + h * 3600_000).toISOString()

const ticket = { organization_id: ORG, contact_id: CONTACT, contacts: { phone_number: '+91 98765 43210' } }
// Exempt billing: every connector the workspace switched on is in use
const billing = [{ organization_id: ORG, billing_exempt: true, whatsapp_mode: 'own' }]

function seed(org) {
  return {
    organizations: [{ id: ORG, name: 'Glow Studio', whatsapp_provider: 'meta', ...org }],
    organization_billing: billing,
    salon_appointments: [
      { id: 'a-old', organization_id: ORG, contact_id: CONTACT, starts_at: hours(-30), status: 'completed', services: [{ name: 'Haircut' }] },
      { id: 'a-cancel', organization_id: ORG, contact_id: CONTACT, starts_at: hours(2), status: 'cancelled', services: [] },
      // Booked from the website with only the phone number
      { id: 'a-next', organization_id: ORG, contact_id: null, customer_phone: '919876543210', starts_at: hours(5), status: 'booked', services: [{ name: 'Facial' }, 'Threading'] },
      { id: 'a-later', organization_id: ORG, contact_id: CONTACT, starts_at: hours(50), status: 'booked', services: [] },
      { id: 'a-other', organization_id: ORG, contact_id: 'someone-else', customer_phone: '911111111111', starts_at: hours(1), status: 'booked', services: [] },
    ],
    salon_invoices: [
      { id: 'i-1', organization_id: ORG, contact_id: CONTACT, number: 'GS-0007', total: 1180, status: 'paid', created_at: hours(-48), public_token: 'tok7' },
      { id: 'i-2', organization_id: ORG, contact_id: CONTACT, number: 'GS-0009', total: 600, status: 'void', created_at: hours(-2), public_token: 'tok9' },
    ],
    commerce_orders: [
      { id: 'o-1', organization_id: ORG, contact_id: CONTACT, order_number: 'ORD-261128-AB12', status: 'delivered', payment_status: 'paid', total_amount: 899, created_at: hours(-90) },
      { id: 'o-2', organization_id: ORG, contact_id: CONTACT, order_number: 'ORD-261130-CD34', status: 'shipped', payment_status: 'pending', total_amount: 1499, created_at: hours(-20) },
    ],
    leads: [
      { id: 'l-1', organization_id: ORG, contact_id: CONTACT, title: 'Bridal package', value: 25000, status: 'active', assigned_to: ME.id, pipeline_stage_id: 's-2', next_follow_up_at: hours(24), updated_at: hours(-1) },
      { id: 'l-won', organization_id: ORG, contact_id: CONTACT, title: 'Old deal', value: 100, status: 'won', assigned_to: ME.id, updated_at: hours(0) },
    ],
    pipeline_stages: [{ id: 's-2', organization_id: ORG, name: 'Quote sent' }],
  }
}

test('Front Desk: the next booking (by contact or phone) and the last bill that was not cancelled', async () => {
  const db = salonDb(seed({ enabled_connectors: ['salon'], enable_commerce: false }))
  const out = await C.ticketCustomer(db, ME, ticket, NOW)
  assert.deepEqual(out.connectors, ['salon'])
  assert.equal(out.booking.id, 'a-next')
  assert.deepEqual(out.booking.services, ['Facial', 'Threading'])
  assert.equal(out.bill.number, 'GS-0007')
  assert.equal(out.bill.total, 1180)
  assert.equal(out.bill.token, 'tok7')
  // E-commerce and the pipeline are not in use: nothing read from them
  assert.equal(out.order, null)
  assert.equal(out.deal, null)
})

test('E-commerce: the latest order', async () => {
  const db = salonDb(seed({ enabled_connectors: [] }))
  const out = await C.ticketCustomer(db, ME, ticket, NOW)
  assert.deepEqual(out.connectors, ['ecommerce'])
  assert.equal(out.order.number, 'ORD-261130-CD34')
  assert.equal(out.order.status, 'shipped')
  assert.equal(out.order.total, 1499)
  assert.equal(out.booking, null)
})

test('Sales Pipeline add-on: the open deal with its stage; not another person\'s deal for someone who sees only theirs', async () => {
  const db = salonDb(seed({ enabled_connectors: ['pipeline'] }))
  const out = await C.ticketCustomer(db, ME, ticket, NOW)
  assert.deepEqual(out.connectors, ['ecommerce', 'pipeline'])
  assert.equal(out.deal.title, 'Bridal package')
  assert.equal(out.deal.stage, 'Quote sent')
  assert.equal(out.deal.value, 25000)
  const theirs = await C.ticketCustomer(db, RAVI, ticket, NOW)
  assert.equal(theirs.deal, null)
  assert.equal(theirs.order.number, 'ORD-261130-CD34')
})

test('No contact and no phone: only the connectors; a failed read leaves that part out', async () => {
  const db = salonDb(seed({ enabled_connectors: ['salon'] }))
  const out = await C.ticketCustomer(db, ME, { organization_id: ORG, contact_id: null, contacts: null }, NOW)
  assert.deepEqual(out, { connectors: ['salon'], booking: null, bill: null, order: null, deal: null })
  const broken = salonDb(seed({ enabled_connectors: ['salon'] }))
  const from = broken.from.bind(broken)
  broken.from = (table) => { if (table === 'salon_invoices') throw new Error('no table'); return from(table) }
  const partly = await C.ticketCustomer(broken, ME, ticket, NOW)
  assert.equal(partly.bill, null)
  assert.equal(partly.booking.id, 'a-next')
})

test('Helpers', () => {
  assert.equal(C.phoneTail('+91 98765-43210'), '9876543210')
  assert.equal(C.phoneTail('12345'), '')
  assert.deepEqual(C.serviceNames([{ name: ' Facial ' }, 'Threading', { service_name: 'Wax' }, null, 7]), ['Facial', 'Threading', 'Wax'])
  assert.deepEqual(C.serviceNames('nope'), [])
  assert.equal(C.nextBooking([{ id: 'x', starts_at: hours(-3), status: 'booked' }], NOW), null)
  assert.equal(C.nextBooking([{ id: 'y', starts_at: hours(-1), status: 'in_service' }], NOW).id, 'y')
})

const F = require('../lib/tickets/customer-facts.ts')

test('The ticket panel\'s words for the customer (India time, the business currency)', () => {
  // 06:00 UTC = 11:30 am India time
  const now = Date.parse('2026-11-30T06:00:00Z')
  assert.equal(F.istWhen('2026-11-30T11:00:00Z', now), 'Today 4:30 pm')
  assert.equal(F.istWhen('2026-12-01T05:00:00Z', now), 'Tomorrow 10:30 am')
  assert.equal(F.istWhen('2026-11-29T03:30:00Z', now), 'Yesterday 9:00 am')
  assert.equal(F.istWhen('2026-12-04T06:30:00Z', now), 'Fri, 4 Dec 12:00 pm')
  // Just after midnight in India is already the next day
  assert.equal(F.istWhen('2026-11-30T18:45:00Z', now), 'Tomorrow 12:15 am')
  assert.equal(F.istWhen(null, now), '')
  const facts = F.customerFacts({
    connectors: ['salon', 'pipeline'],
    booking: { id: 'b1', startsAt: '2026-12-01T11:00:00Z', status: 'requested', services: ['Facial', 'Threading'] },
    bill: { id: 'i1', number: 'GS-0007', total: 1180, status: 'unpaid', createdAt: '2026-11-28T06:00:00Z', token: 'tok7' },
    order: null,
    deal: { id: 'd1', title: 'Bridal package', value: 150000, stage: 'Quote sent', followUpAt: '2026-11-29T05:00:00Z' },
  }, now, 'INR')
  assert.deepEqual(facts.map((f) => f.kind), ['booking', 'bill', 'deal'])
  assert.equal(facts[0].title, 'Tomorrow 4:30 pm')
  assert.equal(facts[0].line, 'Facial, Threading · Waiting for your OK')
  assert.equal(facts[1].title, '₹1,180 · Not paid')
  assert.equal(facts[1].line, 'GS-0007 · 28 Nov')
  assert.equal(facts[1].alert, true)
  assert.equal(facts[1].href, '/i/tok7')
  assert.equal(facts[2].title, 'Bridal package · ₹1,50,000')
  assert.equal(facts[2].line, 'Quote sent · Follow-up yesterday 10:30 am')
  assert.equal(facts[2].alert, true)
  assert.equal(facts[2].href, '/dashboard/leads?deal=d1')
  const shop = F.customerFacts({ connectors: ['ecommerce'], booking: null, bill: null, deal: null,
    order: { id: 'o1', number: 'ORD-1', status: 'payment_pending', paymentStatus: 'pending', total: 99.5, createdAt: '2026-11-29T06:00:00Z' } }, now, 'AED')
  assert.equal(shop[0].title, 'AED 99.50 · Waiting for payment')
  assert.equal(shop[0].alert, true)
  assert.equal(F.nothingYet(['salon', 'ecommerce']), 'No bookings or bills or orders for this customer yet.')
  assert.equal(F.nothingYet([]), 'Nothing saved about this customer yet.')
  assert.deepEqual(F.customerFacts(null), [])
})
