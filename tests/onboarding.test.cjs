require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { salonDb } = require('./salon-fake-db.cjs')

const O = require('../lib/onboarding.ts')
const T = require('../lib/onboarding-tour.ts')
const W = require('../lib/superadmin-workspaces.ts')

// The welcome for new sign-ups (owner, 30 Nov 2026: "ask them for connect sales they will contact you for the setup
// and ... explain about our project features after login").

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const SALES = 'c0ffee00-0000-4000-8000-0000000000bb'
const NOW = Date.parse('2026-11-30T10:00:00Z')
const daysAgo = (n) => new Date(NOW - n * 86_400_000).toISOString()

test('Set-up: lock and migration file', () => {
  assert.equal(O.ONBOARDING_LOCK, 724519047)
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261220_onboarding.sql'), 'utf8'), O.ONBOARDING_SQL)
})

test('The setup call form: a real number, known choices only', () => {
  assert.equal(O.cleanSetupCall({ phone: '123' }).field, 'phone')
  const ok = O.cleanSetupCall({ phone: '98765 43210', time: 'evening', language: 'te', topics: ['whatsapp', 'ai', 'hack', 'ai'], note: '  3   branches ' }).value
  assert.deepEqual(ok, { phone: '+919876543210', time: 'evening', topics: ['whatsapp', 'ai'], language: 'te', note: '3 branches' })
  const plain = O.cleanSetupCall({ phone: '+971 50 123 4567', time: 'midnight', language: 'fr' }).value
  assert.deepEqual([plain.phone, plain.time, plain.language, plain.topics, plain.note], ['+971501234567', 'any', 'en', [], null])
  assert.equal(O.setupCallSentence({ phone: '+919876543210', time: 'evening', language: 'te' }), 'Our team will call you on +91 98765 43210 in the evening, in Telugu.')
  assert.equal(O.setupCallSentence({ phone: '+971501234567', time: 'any', language: 'en' }), 'Our team will call you on +971501234567 soon.')
})

test('Who sees what: owners of a new workspace get the call question, new people the tour', () => {
  const empty = O.readOnboarding(null)
  const base = { state: empty, userId: ME, userCreatedAt: daysAgo(1), orgCreatedAt: daysAgo(1), canManage: true, now: NOW }
  assert.deepEqual(O.welcomeFor(base), { setupCall: true, tour: true })
  assert.deepEqual(O.welcomeFor({ ...base, canManage: false }), { setupCall: false, tour: true }, 'staff: the tour only')
  assert.deepEqual(O.welcomeFor({ ...base, orgCreatedAt: daysAgo(40), userCreatedAt: daysAgo(40) }), { setupCall: false, tour: false }, 'older workspaces see nothing')
  assert.deepEqual(O.welcomeFor({ ...base, orgCreatedAt: daysAgo(40) }), { setupCall: false, tour: true }, 'a new teammate in an older workspace gets the tour')
  assert.deepEqual(O.welcomeFor({ ...base, staffAccount: true }), { setupCall: false, tour: false }, 'our own super admins')
  const asked = O.readOnboarding({ setupCall: { at: daysAgo(0), phone: '+919876543210', time: 'evening' }, tourSeen: { [ME]: daysAgo(0), 'not-an-id': 'x' } })
  assert.equal(asked.setupCall.language, 'en')
  assert.deepEqual(Object.keys(asked.tourSeen), [ME])
  assert.deepEqual(O.welcomeFor({ ...base, state: asked }), { setupCall: false, tour: false })
  assert.deepEqual(O.welcomeFor({ ...base, state: O.readOnboarding({ setupCallSkipped: { at: daysAgo(0) } }) }).setupCall, false)
})

test('The sales deal: notes say who, when and what; the contact is found by number', async () => {
  const notes = O.setupCallNotes({ business: 'Glow Salon', person: 'Teja', email: 'teja@example.com', plan: 'Growth', connector: 'Front Desk', workspaceId: ORG, call: { phone: '+919876543210', time: 'evening', topics: ['whatsapp', 'ai'], language: 'te', note: null } })
  assert.match(notes, /Business: Glow Salon/)
  assert.match(notes, /Call: \+919876543210, Evening \(4 – 8 pm\), in Telugu/)
  assert.match(notes, /Help with: Connect our WhatsApp number, Teach the AI about our business/)
  assert.match(notes, new RegExp(`Workspace id: ${ORG}`))
  const db = salonDb({
    contacts: [{ id: 'k1', organization_id: SALES, phone_number: '+919876543210', email: null, tags: ['Website demo'] }],
    pipeline_stages: [{ id: 'st1', organization_id: SALES, position: 1 }],
    leads: [],
  })
  const id = await O.setupCallLead(db, SALES, { business: 'Glow Salon', person: 'Teja', email: 'teja@example.com', notes, phone: '+919876543210' })
  assert.ok(id)
  assert.equal(db.tables.contacts.length, 1, 'the same person, not a second contact')
  assert.deepEqual(db.tables.contacts[0].tags, ['Website demo', 'Setup call', 'Signed up'])
  assert.equal(db.tables.contacts[0].email, 'teja@example.com')
  const lead = db.tables.leads[0]
  assert.deepEqual([lead.title, lead.priority, lead.source, lead.pipeline_stage_id, lead.organization_id], ['Setup call: Glow Salon', 'high', 'Sign-up', 'st1', SALES])
})

test('Saving: read, change, write', async () => {
  const db = salonDb({ organizations: [{ id: ORG, onboarding: { tourSeen: {} } }] })
  const next = await O.changeOnboarding(db, ORG, (s) => ({ ...s, tourSeen: { ...s.tourSeen, [ME]: daysAgo(0) } }), { ensure: async () => false })
  assert.equal(next.tourSeen[ME], daysAgo(0))
  assert.equal(db.tables.organizations[0].onboarding.tourSeen[ME], daysAgo(0))
})

test('The tour: picked for the plan and the connector, in plain words', () => {
  const ids = (input) => T.tourSlides(input).map((s) => s.id)
  assert.deepEqual(ids({ connector: 'salon', ownWhatsApp: true, website: true, canManage: true }), ['hello', 'chats', 'ai', 'desk', 'campaigns', 'tickets', 'website', 'team'])
  assert.deepEqual(ids({ connector: 'ecommerce', ownWhatsApp: false, website: false, canManage: true }), ['hello', 'shop', 'bills', 'team'], 'Starter: no inbox, AI or campaigns')
  assert.deepEqual(ids({ connector: 'pipeline', ownWhatsApp: true, website: true, canManage: false }), ['hello', 'chats', 'ai', 'pipeline', 'campaigns', 'tickets', 'team'])
  const staff = T.tourSlides({ connector: 'salon', ownWhatsApp: true, website: false, canManage: false })
  assert.equal(staff.find((s) => s.id === 'ai').link, undefined, 'staff are not sent to Settings')
  for (const slide of T.tourSlides({ connector: 'salon', ownWhatsApp: true, website: true, canManage: true })) {
    assert.doesNotMatch(`${slide.title} ${slide.text} ${slide.points.join(' ')}`, /leverage|seamless|robust|utili[sz]e/i)
  }
  assert.deepEqual(T.firstSteps({ connector: 'salon', ownWhatsApp: true, website: true, canManage: true, whatsappConnected: false }).map((s) => s.id), ['whatsapp', 'services', 'ai', 'team'])
  assert.deepEqual(T.firstSteps({ connector: 'ecommerce', ownWhatsApp: true, website: true, canManage: true, whatsappConnected: true }).map((s) => s.id), ['products', 'ai', 'team'])
  assert.deepEqual(T.firstSteps({ connector: 'salon', ownWhatsApp: true, website: true, canManage: false, whatsappConnected: false }), [])
})

test('Super Admin: a setup call asked this week needs attention', () => {
  const billing = { configured: true, exempt: false, status: 'trialing', hasAccess: true, trialDaysLeft: 10, whatsappMode: 'own', messageBalance: 0, aiPaused: false, plan: 'growth', overrides: {} }
  const recent = W.attentionFor({ whatsapp: 'meta', billing, setup_call: { at: daysAgo(2), phone: '+919876543210', time: 'evening' } }, NOW)
  assert.deepEqual(recent[0], { kind: 'setup_call', text: 'Wants a setup call (evening)', urgent: false })
  assert.equal(W.attentionFor({ whatsapp: 'meta', billing, setup_call: { at: daysAgo(9), phone: '+91', time: 'any' } }, NOW).length, 0)
  const summary = W.summarizeWorkspace({ id: ORG, name: 'Glow', slug: 'glow', created_at: daysAgo(1), onboarding: { setupCall: { at: new Date().toISOString(), phone: '+919876543210', time: 'any' } } }, null, 1)
  assert.deepEqual(summary.attention.map((a) => a.text), ['Wants a setup call'])
})
