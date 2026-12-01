require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const P = require('../lib/team-permissions.ts')

// What each teammate may do inside the connectors (owner, 30 Nov 2026: "team management perfect ... how access should
// be, which pages to give access"). Admins and managers do everything, viewers only look, agents get defaults that an
// admin or manager can switch per person.

const admin = { id: 'a', role: 'org_admin' }
const owner = { id: 'o', role: 'owner' }
const manager = { id: 'm', role: 'org_manager' }
const agent = { id: 'g', role: 'sales_employee' }
const viewer = { id: 'v', role: 'viewer' }
const readOnlyAgent = { id: 'r', role: 'sales_employee', read_only: true }

test('admins, owners and managers have every switch', () => {
  for (const person of [admin, owner, manager]) {
    for (const item of P.ACCESS_SWITCHES) assert.equal(P.hasAccess(person, item.key), true, `${person.role} ${item.key}`)
  }
})

test('an agent gets the defaults: discounts yes; cancel bills, refunds, products, setup, team numbers no', () => {
  assert.equal(P.hasAccess(agent, 'desk_discount'), true)
  for (const key of ['desk_cancel_bill', 'desk_team', 'desk_setup', 'shop_products', 'shop_refunds', 'shop_reports', 'shop_setup', 'leads_assign', 'leads_delete', 'leads_setup']) {
    assert.equal(P.hasAccess(agent, key), false, key)
  }
})

test("an agent's own switches win over the defaults, also when saved as text", () => {
  const trusted = { ...agent, access: { shop_refunds: true, desk_discount: false } }
  assert.equal(P.hasAccess(trusted, 'shop_refunds'), true)
  assert.equal(P.hasAccess(trusted, 'desk_discount'), false)
  assert.equal(P.hasAccess({ ...agent, access: '{"leads_assign":true}' }, 'leads_assign'), true)
  assert.equal(P.hasAccess({ ...agent, access: 'not json' }, 'desk_discount'), true)
})

test('viewers see reports and team numbers but change nothing, even when a switch says yes', () => {
  assert.equal(P.hasAccess(viewer, 'shop_reports'), true)
  assert.equal(P.hasAccess(viewer, 'desk_team'), true)
  assert.equal(P.hasAccess({ ...viewer, access: { shop_refunds: true } }, 'shop_refunds'), false)
  assert.equal(P.hasAccess(viewer, 'desk_discount'), false)
})

test('a read-only agent changes nothing but can still look where allowed', () => {
  assert.equal(P.hasAccess({ ...readOnlyAgent, access: { shop_products: true, shop_reports: true } }, 'shop_products'), false)
  assert.equal(P.hasAccess({ ...readOnlyAgent, access: { shop_reports: true } }, 'shop_reports'), true)
  assert.equal(P.hasAccess(readOnlyAgent, 'desk_discount'), false)
})

test('nobody and unknown keys get nothing', () => {
  assert.equal(P.hasAccess(null, 'desk_discount'), false)
  assert.equal(P.hasAccess(admin, 'nope'), false)
})

test('readAccess keeps only known keys with true / false', () => {
  assert.deepEqual(P.readAccess({ shop_refunds: true, desk_team: 'yes', hack: true }), { shop_refunds: true })
  assert.deepEqual(P.readAccess(null), {})
  assert.deepEqual(P.readAccess([true]), {})
})

test('applyAccessChange sets, clears (null = default) and refuses bad input', () => {
  const done = P.applyAccessChange({ shop_refunds: true, desk_team: true }, { shop_refunds: false, desk_team: null, leads_assign: true })
  assert.deepEqual(done, { access: { shop_refunds: false, leads_assign: true } })
  assert.ok('error' in P.applyAccessChange({}, { unknown_key: true }))
  assert.ok('error' in P.applyAccessChange({}, { shop_refunds: 'on' }))
  assert.ok('error' in P.applyAccessChange({}, {}))
  assert.ok('error' in P.applyAccessChange({}, null))
})

test('accessOf lists every switch; only agents have switches to change', () => {
  const all = P.accessOf(agent)
  assert.equal(Object.keys(all).length, P.ACCESS_SWITCHES.length)
  assert.equal(P.switchable(agent), true)
  assert.equal(P.switchable(manager), false)
  assert.equal(P.switchable(viewer), false)
})

test('each connector has its switches, with words for the screens and a refusal sentence', () => {
  for (const connector of ['pipeline', 'salon', 'ecommerce']) {
    const items = P.switchesFor(connector)
    assert.ok(items.length >= 3, connector)
    for (const item of items) {
      assert.ok(item.label && item.help, item.key)
      assert.ok(P.accessDenied(item.key).length > 10, item.key)
    }
  }
})

test('the migration on record matches the SQL the app runs, and the lock is the next free one', () => {
  const file = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261222_team_permissions.sql'), 'utf8')
  assert.ok(file.includes(P.TEAM_PERMISSIONS_SQL.split('\n')[1]))
  assert.equal(P.TEAM_PERMISSIONS_LOCK, 724519049)
})

// The routes ask for the right switch (read from the source, so a later edit that drops a check fails here)
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')

test('money and setup routes are guarded by the switches', () => {
  assert.match(read('app/api/commerce/returns/route.ts'), /access: 'shop_refunds'/)
  assert.match(read('app/api/commerce/reports/route.ts'), /access: 'shop_reports'/)
  assert.match(read('app/api/commerce/products/route.ts'), /access: 'shop_products'/)
  assert.match(read('app/api/commerce/products/import/route.ts'), /access: 'shop_products'/)
  assert.match(read('app/api/commerce/orders/route.ts'), /paymentStatus === 'refunded' && !hasAccess\(authResult.user, 'shop_refunds'\)/)
  assert.match(read('app/api/salon/act/route.ts'), /desk_cancel_bill/)
  assert.match(read('app/api/salon/act/route.ts'), /desk_discount/)
  assert.match(read('app/api/salon/performance/route.ts'), /'desk_team'/)
  assert.match(read('app/api/salon/services/route.ts'), /'desk_setup'/)
  assert.match(read('app/api/pipeline/stages/route.ts'), /'leads_setup'/)
  assert.match(read('app/api/pipeline/leads/[id]/route.ts'), /'leads_delete'/)
  assert.match(read('lib/pipeline/server.ts'), /canAssign: hasAccess\(user, 'leads_assign'\)/)
  // The online payments card is shared by Store → Website and Front Desk → Setup → Website
  assert.match(read('app/api/commerce/storefront/payments/route.ts'), /hasAccess\(access.user, 'shop_setup'\) && !hasAccess\(access.user, 'desk_setup'\)/)
  // Viewers may look at attendance but never get the mark buttons
  assert.match(read('app/api/salon/attendance/route.ts'), /canMark: manager && can\(user, 'records.write'\)/)
})

test('no connector route still asks only for the old manager check', () => {
  for (const dir of ['app/api/salon', 'app/api/commerce', 'app/api/pipeline']) {
    const walk = (d) => fs.readdirSync(path.join(__dirname, '..', d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`])
    for (const file of walk(dir).filter((f) => f.endsWith('route.ts'))) {
      assert.doesNotMatch(read(file), /automation\.manage/, file)
    }
  }
})
