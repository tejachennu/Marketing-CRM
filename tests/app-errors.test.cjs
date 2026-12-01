require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { salonDb } = require('./salon-fake-db.cjs')

const E = require('../lib/app-errors.ts')

// Crash reporting in our own hands (owner, 1 Dec 2026: "fix all issues")

const ORG = 'c0ffee00-0000-4000-8000-0000000000dd'
const STACK = '#0 _NewBillScreenState._save (package:wama_mobile/screens/front_desk/new_bill_screen.dart:88:7)\n#1 FrontDesk.total (package:wama_mobile/screens/front_desk/logic.dart:40:3)'

test('a report is cleaned: personal details blanked, sizes capped, unknown kinds read as uncaught', () => {
  const r = E.cleanAppError({ kind: 'flutter', message: 'Bad state for priya@gmail.com +91 98765 43210 order 1234567890123', stack: STACK, screen: 'screens/front_desk/new_bill_screen.dart', appVersion: '1.0.0+1', platform: 'android' })
  assert.equal(r.kind, 'flutter')
  assert.equal(r.message, 'Bad state for [email] [number] order [number]')
  assert.equal(r.stack.split('\n').length, 2)
  assert.equal(r.platform, 'android')
  assert.equal(E.cleanAppError({ message: 'x', kind: 'nonsense' }).kind, 'uncaught')
  assert.equal(E.cleanAppError({ message: '   ' }), null)
  assert.equal(E.cleanAppError(null), null)
  assert.equal(E.cleanAppError({ message: 'm'.repeat(900) }).message.length, 500)
  assert.equal(E.scrubPersonal('token eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl'), 'token [token]')
})

test('the same problem has the same fingerprint (numbers and ids aside); another place is another problem', () => {
  const a = E.errorFingerprint({ message: 'RangeError: index 3 out of 5', stack: STACK })
  const b = E.errorFingerprint({ message: 'RangeError: index 7 out of 9', stack: STACK })
  assert.equal(a, b)
  const elsewhere = E.errorFingerprint({ message: 'RangeError: index 3 out of 5', stack: STACK.replace('new_bill_screen.dart:88', 'checkout_screen.dart:12') })
  assert.notEqual(a, elsewhere)
})

test('saved once per problem per workspace; the same again raises the count', async () => {
  const db = salonDb({ organizations: [{ id: ORG, name: 'Glow Studio' }], app_errors: [] })
  const report = E.cleanAppError({ kind: 'flutter', message: 'Null check operator used on a null value', stack: STACK, appVersion: '1.0.0+1' })
  assert.equal(await E.saveAppError(db, { organizationId: ORG, userId: 'u1' }, report), 'new')
  assert.equal(await E.saveAppError(db, { organizationId: ORG, userId: 'u2' }, report), 'again')
  assert.equal(await E.saveAppError(db, { organizationId: null, userId: null }, report), 'new', 'before sign-in is its own row')
  assert.equal(db.tables.app_errors.length, 2)
  const row = db.tables.app_errors.find((r) => r.organization_id === ORG)
  assert.equal(row.count, 2)
  assert.equal(row.user_id, 'u2')
  const list = await E.latestAppErrors(db)
  assert.equal(list.ready, true)
  assert.deepEqual(list.errors.map((e) => e.workspace).sort(), ['Before sign-in', 'Glow Studio'])
  // A database that refuses: never throws
  const broken = { from: () => { throw new Error('down') } }
  assert.equal(await E.saveAppError(broken, { organizationId: ORG, userId: null }, report), 'failed')
})

test('the migration file is the same SQL; the lock is the next free one; the route is open after a plan ends', () => {
  const file = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261223_app_errors.sql'), 'utf8')
  assert.equal(file, E.APP_ERRORS_SQL)
  assert.equal(E.APP_ERRORS_LOCK, 724519050)
  const gate = require('../lib/billing-gate.ts')
  assert.equal(gate.openWhenEnded('/api/mobile/errors', 'POST'), true)
  const route = fs.readFileSync(path.join(__dirname, '..', 'app/api/mobile/errors/route.ts'), 'utf8')
  assert.match(route, /checkRateLimit\(`app-errors:user:/)
  assert.match(route, /checkRateLimit\(`app-errors:ip:/)
})
