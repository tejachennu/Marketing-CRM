require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { salonDb } = require('./salon-fake-db.cjs')

const F = require('../lib/pipeline/forms-rules.ts')
const D = require('../lib/pipeline/dashboard.ts')
const S = require('../lib/pipeline/forms-store.ts')
const { compileMetaFlowJSON } = require('../lib/flows/meta-flows-spec.ts')

// Sales Pipeline forms (owner, 2 Dec 2026): forms built once, sent from a deal as a link or a WhatsApp form, and the
// admin dashboard.

const ORG = 'c0ffee00-0000-4000-8000-0000000000aa'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const RAVI = 'bbbbbbbb-0000-4000-8000-000000000002'
const LEAD = 'dddddddd-0000-4000-8000-000000000001'
const CONTACT = 'eeeeeeee-0000-4000-8000-000000000001'
const STAGE_A = '11111111-0000-4000-8000-000000000001'
const STAGE_B = '11111111-0000-4000-8000-000000000002'
const FORM = '22222222-0000-4000-8000-000000000001'
const REQ = '33333333-0000-4000-8000-000000000001'
const actor = (db, extra = {}) => ({ db, organizationId: ORG, userId: ME, seeAll: true, canAssign: true, ...extra })

const FIELDS = [
  { id: 'f1', label: 'Your name', type: 'text', required: true },
  { id: 'f2', label: 'Budget', type: 'choice', required: false, options: ['Under 1 lakh', '1 to 5 lakh'] },
  { id: 'f3', label: 'Rooms', type: 'multi', required: false, options: ['Kitchen', 'Bedroom', 'Hall'] },
  { id: 'f4', label: 'Visit day', type: 'date', required: false },
  { id: 'f5', label: 'Email', type: 'email', required: false },
]

const seed = (extra = {}) => salonDb({
  organizations: [{ id: ORG, name: 'Magnetora AI', contact_phone: '+919876543210' }],
  users: [{ id: ME, organization_id: ORG, full_name: 'Teja' }, { id: RAVI, organization_id: ORG, full_name: 'Ravi' }],
  contacts: [{ id: CONTACT, organization_id: ORG, first_name: 'Asha', last_name: 'Rao', phone_number: '919812345678' }],
  pipeline_stages: [{ id: STAGE_A, organization_id: ORG, name: 'New', position: 0 }, { id: STAGE_B, organization_id: ORG, name: 'Details in', position: 1 }],
  leads: [{ id: LEAD, organization_id: ORG, title: 'Kitchen work', status: 'active', assigned_to: RAVI, contact_id: CONTACT, value: 50000, pipeline_stage_id: STAGE_A }],
  lead_activities: [],
  lead_forms: [{ id: FORM, organization_id: ORG, name: 'Your requirement', intro: '', thanks: '', fields: FIELDS, stage_on_fill: STAGE_B, active: true, wa_status: 'none' }],
  lead_form_requests: [],
  device_tokens: [],
  salon_settings: [],
  ...extra,
})

test('Set-up: lock and migration file', () => {
  assert.equal(S.PIPELINE_FORMS_LOCK, 724519052)
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261225_pipeline_forms.sql'), 'utf8'), S.PIPELINE_FORMS_SQL)
  assert.match(S.PIPELINE_FORMS_SQL, /ALTER TABLE lead_form_requests ENABLE ROW LEVEL SECURITY/)
})

test('Forms: checked with plain errors that name the question', () => {
  assert.match(F.cleanForm({ fields: [{ label: 'x' }] }).error, /name/)
  assert.match(F.cleanForm({ name: 'A', fields: [] }).error, /at least one question/)
  assert.match(F.cleanForm({ name: 'A', fields: [{ label: 'Ok' }, { label: '' }] }).error, /^Question 2: write the question/)
  assert.match(F.cleanForm({ name: 'A', fields: [{ label: 'Pick', type: 'choice', options: ['Only one'] }] }).error, /at least two choices/)
  assert.match(F.cleanForm({ name: 'A', fields: [{ label: 'Pick', type: 'choice', options: ['A very very long choice that WhatsApp cuts', 'B'] }] }).error, /30 letters/)
  assert.match(F.cleanForm({ name: 'A', fields: Array.from({ length: 21 }, (_, i) => ({ label: `Q${i}` })) }).error, /up to 20/)

  const ok = F.cleanForm({ name: '  Site   visit ', fields: [{ label: 'Name', type: 'text', required: true }, { id: 'f9', label: 'Day', type: 'date' }, { label: 'Size', type: 'choice', options: ['S', 'M', 'S', ' '] }], stageOnFill: STAGE_B, extra: 1 })
  assert.equal(ok.value.name, 'Site visit')
  assert.deepEqual(ok.value.fields.map((f) => f.id), ['f1', 'f9', 'f2'], 'kept ids stay, new ones take the next free')
  assert.deepEqual(ok.value.fields[2].options, ['S', 'M'], 'duplicate and empty choices dropped')
  assert.equal(ok.value.stageOnFill, STAGE_B)
  assert.equal(F.cleanForm({ name: 'A', fields: [{ label: 'x', type: 'weird' }] }).value.fields[0].type, 'text')
})

test('Answers: required, choices, email, phone, number and dates are checked', () => {
  assert.match(F.cleanAnswers(FIELDS, {}).error, /Please answer "Your name"/)
  assert.equal(F.cleanAnswers(FIELDS, { f1: 'Asha', f2: 'Nope' }).field, 'f2')
  assert.match(F.cleanAnswers(FIELDS, { f1: 'Asha', f5: 'not-an-email' }).error, /email address/)
  assert.match(F.cleanAnswers(FIELDS, { f1: 'Asha', f4: '2026-02-30' }).error, /needs a date/)
  const ok = F.cleanAnswers(FIELDS, { f1: '  Asha  Rao ', f2: '1 to 5 lakh', f3: ['Hall', 'Garage', 'Hall'], f4: '2026-12-20', f5: 'asha@example.com', junk: 'x' })
  assert.deepEqual(ok.value, { f1: 'Asha Rao', f2: '1 to 5 lakh', f3: ['Hall'], f4: '2026-12-20', f5: 'asha@example.com' })
  const phone = F.cleanAnswers([{ id: 'f1', label: 'Phone', type: 'phone', required: true }], { f1: '12' })
  assert.match(phone.error, /phone number/)
  const lenient = F.cleanAnswers(FIELDS, { f2: 'Nope', f5: 'bad' }, { lenient: true })
  assert.deepEqual(lenient.value, {}, 'from WhatsApp a bad value is dropped, never the whole form')
  assert.equal(F.readDate('1766188800000'), '2025-12-20', 'WhatsApp date picker in milliseconds → India date')
})

test('Answers read back in question order, with a short summary for the history', () => {
  const rows = F.answerRows(FIELDS, { f1: 'Asha', f3: ['Kitchen', 'Hall'], f4: '2026-12-20' })
  assert.deepEqual(rows.map((r) => r.value), ['Asha', '', 'Kitchen, Hall', '20 Dec 2026', ''])
  assert.equal(F.answersSummary(FIELDS, { f1: 'Asha', f3: ['Kitchen'] }), 'Your name: Asha · Rooms: Kitchen')
})

test('WhatsApp form: the same questions compile to a valid Meta Flow, and answers map back', () => {
  const screens = F.formScreens({ name: 'Your requirement for the kitchen work', intro: 'Tell us a little.', fields: [...FIELDS, { id: 'f6', label: 'Which of these rooms need new tiles?', type: 'choice', required: true, options: ['All', 'Some'] }] })
  assert.equal(screens.length, 1)
  assert.equal(screens[0].title.length <= 30, true)
  const json = compileMetaFlowJSON(screens)
  const children = json.screens[0].layout.children[0].children
  const types = children.map((c) => c.type)
  assert.deepEqual(types.filter((t) => t !== 'TextCaption'), ['TextBody', 'TextInput', 'RadioButtonsGroup', 'CheckboxGroup', 'DatePicker', 'TextInput', 'RadioButtonsGroup', 'Footer'])
  const longChoice = children.find((c) => c.name === 'f6')
  assert.equal(longChoice.label, 'Pick one', 'a choice question over 30 letters goes above as text')
  assert.equal(children.find((c) => c.name === 'f5')['input-type'], 'email')
  assert.deepEqual(children.find((c) => c.name === 'f2')['data-source'].map((o) => o.id), ['o1', 'o2'])

  const many = F.formScreens({ name: 'Long', fields: Array.from({ length: 17 }, (_, i) => ({ id: `f${i + 1}`, label: `Question ${i + 1}`, type: 'text', required: false })) })
  assert.deepEqual(many.map((s) => s.id), ['STEP_A', 'STEP_B', 'STEP_C'])
  assert.doesNotThrow(() => compileMetaFlowJSON(many))

  const answers = F.answersFromWhatsApp(FIELDS, { f1: 'Asha', f2: 'o2', f3: ['o1', 'o3'], f4: '2026-12-20', flow_token: 'lf:x' })
  assert.deepEqual(answers, { f1: 'Asha', f2: '1 to 5 lakh', f3: ['Kitchen', 'Hall'], f4: '2026-12-20' })

  const before = F.formHash({ name: 'A', fields: FIELDS })
  assert.equal(F.formHash({ name: 'A', fields: FIELDS }), before)
  assert.notEqual(F.formHash({ name: 'A', fields: [...FIELDS.slice(0, 4)] }), before, 'a changed form needs a new WhatsApp form')
  assert.equal(F.requestFromFlowToken(F.formFlowToken(REQ)), REQ)
  assert.equal(F.requestFromFlowToken('bk:' + REQ), null)
  assert.equal(F.requestFromFlowToken('order_123'), null)
})

test('Every starter form is valid as it is', () => {
  for (const starter of F.FORM_STARTERS) {
    const checked = F.cleanForm(starter)
    assert.ok('value' in checked, `${starter.key}: ${checked.error}`)
    assert.doesNotThrow(() => compileMetaFlowJSON(F.formScreens(checked.value)), starter.key)
  }
})

test('Store: a request keeps a copy of the questions; editing the form later never changes it', async () => {
  const db = seed()
  const form = await S.getForm(db, ORG, FORM)
  const request = await S.createRequest(actor(db), db.tables.leads[0], form, 'link')
  assert.equal(request.status, 'sent')
  assert.ok(F.isFormLinkToken(request.token))
  assert.equal(request.snapshot.fields.length, 5)
  await S.saveForm(actor(db), F.cleanForm({ name: 'Changed', fields: [{ label: 'Only one' }] }).value, FORM)
  const again = await S.requestByToken(db, request.token)
  assert.equal(again.snapshot.fields.length, 5)
  assert.equal(again.form_name, 'Your requirement')
})

test('Store: opened once, filled once; the deal gets the answers, moves stage and the owner hears', async () => {
  const db = seed()
  const form = await S.getForm(db, ORG, FORM)
  const made = await S.createRequest(actor(db), db.tables.leads[0], form, 'link')
  await S.markOpened(db, await S.requestByToken(db, made.token))
  await S.markOpened(db, await S.requestByToken(db, made.token))
  assert.equal(db.tables.lead_activities.filter((a) => /opened the form/.test(a.content)).length, 1)

  const request = await S.requestByToken(db, made.token)
  assert.equal(request.status, 'opened')
  const saved = await S.saveAnswers(db, request, { f1: 'Asha', f3: ['Kitchen'] }, 'web')
  assert.deepEqual(saved, { ok: true })
  const done = await S.requestByToken(db, made.token)
  assert.equal(done.status, 'filled')
  assert.equal(done.filled_via, 'web')
  assert.ok(db.tables.lead_activities.some((a) => a.content === 'Form filled: Your requirement. Your name: Asha · Rooms: Kitchen'))
  assert.equal(db.tables.leads[0].pipeline_stage_id, STAGE_B, 'the form moved the deal to its stage')
  assert.ok(db.tables.lead_activities.some((a) => a.content === 'Moved to Details in (the form was filled)'))

  assert.match((await S.saveAnswers(db, done, { f1: 'Again' }, 'web')).error, /already filled/)
})

test('Store: a cancelled form cannot be filled; WhatsApp answers find their request by token', async () => {
  const db = seed()
  const form = await S.getForm(db, ORG, FORM)
  const first = await S.createRequest(actor(db), db.tables.leads[0], form, 'link')
  const cancelled = await S.cancelRequest(actor(db), LEAD, first.id)
  assert.equal(cancelled.request.status, 'cancelled')
  assert.match((await S.saveAnswers(db, await S.requestByToken(db, first.token), { f1: 'x' }, 'web')).error, /cancelled/)

  const second = await S.createRequest(actor(db), db.tables.leads[0], form, 'whatsapp')
  assert.equal(await S.handleFormReply(db, ORG, 'bk:' + second.id, {}), false, 'not our token: left to the others')
  assert.equal(await S.handleFormReply(db, ORG, F.formFlowToken(second.id), { f1: 'Asha', f2: 'o1', flow_token: F.formFlowToken(second.id) }), true)
  const filled = await S.requestByToken(db, second.token)
  assert.equal(filled.status, 'filled')
  assert.equal(filled.filled_via, 'whatsapp')
  assert.deepEqual(filled.answers, { f1: 'Asha', f2: 'Under 1 lakh' })
  assert.equal(await S.handleFormReply(db, 'c0ffee00-0000-4000-8000-0000000000bb', F.formFlowToken(second.id), {}), true, 'another workspace: claimed but nothing saved')
})

test('Store: a form already sent is switched off, not deleted', async () => {
  const db = seed()
  await S.createRequest(actor(db), db.tables.leads[0], await S.getForm(db, ORG, FORM), 'link')
  assert.deepEqual(await S.removeForm(actor(db), FORM), { removed: false, archived: true })
  assert.equal(db.tables.lead_forms[0].active, false)
  const fresh = seed({ lead_form_requests: [] })
  assert.deepEqual(await S.removeForm(actor(fresh), FORM), { removed: true, archived: false })
  assert.equal(fresh.tables.lead_forms.length, 0)
})

test('WhatsApp form state: ready only while the published questions match', () => {
  const base = { name: 'A', intro: '', fields: FIELDS }
  const hash = F.formHash(base)
  assert.equal(S.whatsAppState({ ...base, wa_status: 'ready', wa_flow_id: '123', wa_hash: hash }), 'ready')
  assert.equal(S.whatsAppState({ ...base, name: 'B', wa_status: 'ready', wa_flow_id: '123', wa_hash: hash }), 'needs_publish')
  assert.equal(S.whatsAppState({ ...base, wa_status: 'failed' }), 'failed')
  const message = S.buildFormFlowMessage('+91 98123 45678', { flowId: '99', requestId: REQ, body: 'Please fill', screen: 'STEP_A' })
  assert.equal(message.to, '919812345678')
  assert.equal(message.interactive.action.parameters.flow_token, `lf:${REQ}`)
  assert.equal(message.interactive.action.parameters.flow_cta.length <= 20, true)
})

test('Message with the link: plain words, first name only', () => {
  assert.equal(F.formMessage({ customer: 'Asha Rao', business: 'Ravi Interiors', form: 'Your requirement', link: 'https://x/f/abc' }), 'Hi Asha, please fill in this short form for Ravi Interiors: Your requirement\nhttps://x/f/abc')
  assert.equal(F.formMessage({ form: 'Visit', link: 'L' }), 'Hi, please fill in this short form: Visit\nL')
})

// ── Dashboard ───────────────────────────────────────────────────────────────

const RANGE = { start: '2026-11-30T18:30:00.000Z', end: '2026-12-31T18:30:00.000Z' } // December in India time

test('Dashboard: forms sent, opened, filled, per form and per person', () => {
  const report = D.formsReport([
    { form_id: 'a', form_name: 'Req', status: 'filled', sent_by: ME, sent_at: '2026-12-02T05:00:00Z', opened_at: '2026-12-02T05:10:00Z', filled_at: '2026-12-02T07:00:00Z' },
    { form_id: 'a', form_name: 'Req', status: 'opened', sent_by: RAVI, sent_at: '2026-12-03T05:00:00Z', opened_at: '2026-12-03T06:00:00Z' },
    { form_id: 'b', form_name: 'Visit', status: 'sent', sent_by: RAVI, sent_at: '2026-12-04T05:00:00Z' },
    { form_id: 'b', form_name: 'Visit', status: 'cancelled', sent_by: RAVI, sent_at: '2026-12-04T05:00:00Z' },
    { form_id: 'b', form_name: 'Visit', status: 'sent', sent_by: RAVI, sent_at: '2026-11-01T05:00:00Z' },
  ], RANGE)
  assert.equal(report.sent, 3)
  assert.equal(report.opened, 2)
  assert.equal(report.filled, 1)
  assert.equal(report.fillRate, 33)
  assert.equal(report.hoursToFill, 2)
  assert.equal(report.waiting, 3, 'waiting counts every unfilled form, any day')
  assert.deepEqual(report.byForm.map((f) => [f.name, f.sent, f.filled]), [['Req', 2, 1], ['Visit', 1, 0]])
  assert.deepEqual(report.byPerson[RAVI], { sent: 2, filled: 0 })
})

test('Dashboard: one row per teammate from the report, the board and the forms', () => {
  const rows = D.dashboardTeam({
    team: [{ id: ME, full_name: 'Teja', role: 'org_admin' }, { id: RAVI, full_name: 'Ravi', role: 'sales_employee' }],
    byOwner: [{ id: RAVI, name: 'Ravi', open: 3, openValue: 90000, won: 2, wonValue: 120000, lost: 1, winRate: 67 }, { id: null, name: 'No owner', open: 1, openValue: 5000, won: 0, wonValue: 0, lost: 0, winRate: null }],
    board: [{ id: RAVI, name: 'Ravi', overdue: 2, dueToday: 1, chats: 4, unreadChats: 1 }, { id: null, name: 'No owner', overdue: 0, dueToday: 0, chats: 0, unreadChats: 0 }],
    forms: { [RAVI]: { sent: 5, filled: 3 } },
  })
  assert.deepEqual(rows.map((r) => r.name), ['Ravi', 'Teja', 'No owner'])
  assert.deepEqual([rows[0].won, rows[0].wonValue, rows[0].overdue, rows[0].formsFilled, rows[0].chats], [2, 120000, 2, 3, 4])
})

test('Dashboard: sales day by day in India time, week by week for long ranges', () => {
  const leads = [
    { created_at: '2026-12-01T20:00:00Z', status: 'won', won_at: '2026-12-02T04:00:00Z', value: 1000 }, // 2 Dec IST both
    { created_at: '2026-12-02T06:00:00Z', status: 'active', value: 500 },
    { created_at: '2026-11-15T06:00:00Z', status: 'won', won_at: '2026-11-20T06:00:00Z', value: 9999 }, // outside
  ]
  const daily = D.salesTrend(leads, RANGE)
  assert.equal(daily.by, 'day')
  assert.equal(daily.points.length, 31)
  const second = daily.points.find((p) => p.key === '2026-12-02')
  assert.deepEqual([second.created, second.won, second.wonValue], [2, 1, 1000])
  const yearly = D.salesTrend(leads, { start: '2025-12-31T18:30:00.000Z', end: '2026-12-31T18:30:00.000Z' })
  assert.equal(yearly.by, 'week')
  assert.ok(yearly.points.length >= 52 && yearly.points.length <= 54)
  assert.equal(yearly.points.reduce((s, p) => s + p.wonValue, 0), 10999)
})

// ── Fixes from the review (2 Dec 2026) ──────────────────────────────────────

/** A tiny stand-in for the database: every query ends with `answer(table, kind)`. */
function stubDb(answer) {
  return {
    from(table) {
      let kind = 'select'
      const chain = {
        select() { return chain }, eq() { return chain }, in() { return chain }, neq() { return chain }, order() { return chain }, range() { return chain }, limit() { return chain },
        update() { kind = 'update'; return chain }, delete() { kind = 'delete'; return chain }, insert() { kind = 'insert'; return chain },
        maybeSingle() { return Promise.resolve(answer(table, kind)) },
        then(ok, bad) { return Promise.resolve(answer(table, kind)).then(ok, bad) },
      }
      return chain
    },
  }
}

test('Review fix: a form on another deal cannot be cancelled from this one', async () => {
  const db = seed({ leads: [
    { id: LEAD, organization_id: ORG, title: 'Kitchen work', status: 'active', assigned_to: RAVI, contact_id: CONTACT },
    { id: 'dddddddd-0000-4000-8000-000000000002', organization_id: ORG, title: 'Mine', status: 'active', assigned_to: ME },
  ] })
  const other = await S.createRequest(actor(db), db.tables.leads[0], await S.getForm(db, ORG, FORM), 'link')
  const tried = await S.cancelRequest(actor(db), 'dddddddd-0000-4000-8000-000000000002', other.id)
  assert.match(tried.error, /already filled or cancelled/)
  assert.equal((await S.requestByToken(db, other.token)).status, 'sent')
  assert.equal((await S.cancelRequest(actor(db), LEAD, other.id)).request.status, 'cancelled')
})

test('Review fix: WhatsApp answers that cannot be saved throw (the webhook answers 500 and WhatsApp sends them again)', async () => {
  const request = { id: REQ, organization_id: ORG, lead_id: LEAD, status: 'sent', form_name: 'X', snapshot: { fields: FIELDS } }
  const readFails = stubDb(() => ({ data: null, error: { message: 'connection reset' } }))
  await assert.rejects(S.handleFormReply(readFails, ORG, F.formFlowToken(REQ), { f1: 'Asha' }), /could not be read/)
  const saveFails = stubDb((table, kind) => (kind === 'update' ? { data: null, error: { message: 'timeout' } } : { data: request, error: null }))
  await assert.rejects(S.handleFormReply(saveFails, ORG, F.formFlowToken(REQ), { f1: 'Asha' }), /could not be saved/)
  const alreadyFilled = stubDb(() => ({ data: { ...request, status: 'filled' }, error: null }))
  assert.equal(await S.handleFormReply(alreadyFilled, ORG, F.formFlowToken(REQ), { f1: 'Asha' }), true, 'sent twice: fine, nothing to redo')
})

test('Review fix: a failed check never deletes a form', async () => {
  const db = stubDb((table, kind) => (table === 'lead_form_requests' ? { data: null, count: null, error: { message: 'down' } } : { data: null, error: null }))
  await assert.rejects(S.removeForm(actor(db), FORM), /down/)
})

test('Review fix: a WhatsApp form Meta already published (answer lost) is used, not stuck as "not accepted"', async () => {
  const db = seed()
  const row = db.tables.lead_forms[0]
  Object.assign(row, { wa_flow_id: 'F1', wa_hash: F.formHash({ name: row.name, intro: row.intro, fields: F.readFields(row.fields) }), wa_status: 'failed', wa_error: 'time-out' })
  const calls = []
  const fetcher = async (url, init = {}) => {
    calls.push(`${init.method || 'GET'} ${url.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+\//, '')}`)
    return new Response(JSON.stringify({ id: 'F1', status: 'PUBLISHED' }), { status: 200 })
  }
  const org = { id: ORG, whatsapp_provider: 'facebook', whatsapp_api_token: 't', whatsapp_business_account_id: 'w', whatsapp_phone_number_id: 'p', whatsapp_graph_api_version: 'v25.0' }
  assert.deepEqual(await S.publishWhatsAppForm(db, org, row, { fetcher }), { flowId: 'F1' })
  assert.deepEqual(calls, ['GET F1?fields=id,status'], 'only asked Meta, made nothing new')
  assert.equal(row.wa_status, 'ready')
  assert.equal(S.whatsAppState(row), 'ready')
})

test('Review fix: the business number on the form page carries its country code', async () => {
  const db = seed({ salon_settings: [{ organization_id: ORG, business_name: 'Ravi Interiors', phone: '98765 43210' }] })
  assert.deepEqual(await S.formBusiness(db, ORG), { name: 'Ravi Interiors', logo: null, phone: '+919876543210' })
})

// ── Photo or file questions (2 Dec 2026) ────────────────────────────────────

const FILE_FIELDS = [{ id: 'f1', label: 'Your name', type: 'text', required: true }, { id: 'f2', label: 'Site photos', type: 'file', required: true }]

test('Files: only photos and documents up to 10 MB', () => {
  assert.equal(F.fileProblem('site.JPG', 2_000_000), null)
  assert.equal(F.fileProblem('gst.pdf', 9_000_000), null)
  assert.match(F.fileProblem('run.exe', 100), /photo .* PDF, Word or Excel/)
  assert.match(F.fileProblem('page.svg', 100), /photo/, 'svg can carry scripts: refused')
  assert.match(F.fileProblem('big.pdf', 11 * 1024 * 1024), /bigger than 10 MB/)
  assert.match(F.fileProblem('empty.png', 0), /empty/)
  assert.equal(F.storedFileName('My Site Photo (1).jpeg', 1764000000000, 'ab12cd'), '1764000000000-ab12cd-My_Site_Photo_1.jpeg')
  assert.equal(F.fileNameOf('forms/o/r/f2/1764000000000-ab12cd-My_Site_Photo_1.jpeg'), 'My_Site_Photo_1.jpeg')
  assert.equal(F.cleanForm({ name: 'A', fields: [{ label: 'Photo', type: 'file' }] }).value.fields[0].type, 'file')
})

test('Files: an answer may only point at files in its own folder', () => {
  const folder = (fieldId) => F.fileFolder(ORG, REQ, fieldId)
  const mine = `${folder('f2')}1-aa-site.jpg`
  const ok = F.cleanAnswers(FILE_FIELDS, { f1: 'Asha', f2: [mine, mine, `${folder('f2')}2-bb-plan.pdf`] }, { fileFolder: folder })
  assert.deepEqual(ok.value.f2, [mine, `${folder('f2')}2-bb-plan.pdf`])
  const others = [
    `forms/${ORG}/aaaaaaaa-0000-4000-8000-000000000009/f2/1-aa-x.jpg`, // another customer's form
    `${folder('f1')}1-aa-x.jpg`, // another question
    `${folder('f2')}sub/1-aa-x.jpg`, // a folder below
    `${folder('f2')}1-aa-x.exe`, // not a photo or document
    `${folder('f2')}../../x.jpg`,
  ]
  assert.match(F.cleanAnswers(FILE_FIELDS, { f1: 'Asha', f2: others }, { fileFolder: folder }).error, /Please answer "Site photos"/)
  const many = Array.from({ length: 5 }, (_, i) => `${folder('f2')}${i}-aa-p.png`)
  assert.equal(F.cleanAnswers(FILE_FIELDS, { f1: 'A', f2: many }, { fileFolder: folder }).value.f2.length, 3, 'up to 3 a question')
  assert.equal(F.cleanAnswers(FILE_FIELDS, { f1: 'A', f2: [mine] }, { lenient: true }).value.f2, undefined, 'no folder given (WhatsApp): never a file')
  const rows = F.answerRows(FILE_FIELDS, { f1: 'Asha', f2: [mine] })
  assert.deepEqual(rows[1], { id: 'f2', label: 'Site photos', value: 'site.jpg', files: [mine] })
  assert.equal(F.answersSummary(FILE_FIELDS, { f1: 'Asha', f2: [mine] }), 'Your name: Asha · Site photos: 1 file')
})

test('Files: a form that asks for a file goes as a link, never as a WhatsApp form', async () => {
  assert.equal(F.asksForFile(FILE_FIELDS), true)
  const screens = F.formScreens({ name: 'A', fields: FILE_FIELDS })
  assert.deepEqual(screens[0].layout.children.map((c) => c.id), ['f1'])
  assert.equal(S.whatsAppState({ name: 'A', intro: '', fields: FILE_FIELDS, wa_status: 'ready', wa_flow_id: '1', wa_hash: F.formHash({ name: 'A', fields: FILE_FIELDS }) }), 'off')
  const result = await S.publishWhatsAppForm(seed(), { whatsapp_provider: 'facebook', whatsapp_api_token: 't', whatsapp_business_account_id: 'w', whatsapp_phone_number_id: 'p' }, { id: FORM, name: 'A', intro: '', fields: FILE_FIELDS })
  assert.match(result.problem, /goes as a link/)
})

test('Files: the upload address is only for an open form, its own question and folder; the private bucket is made once', async () => {
  const calls = []
  let bucket = false
  const db = {
    storage: {
      createBucket: async (name, options) => { calls.push(['createBucket', name, options.public]); bucket = true; return { data: {}, error: null } },
      from: (name) => ({
        createSignedUploadUrl: async (path) => { calls.push(['sign', name, path]); return bucket ? { data: { token: 'tok', path }, error: null } : { data: null, error: { message: 'Bucket not found' } } },
      }),
    },
  }
  const request = { id: REQ, organization_id: ORG, status: 'opened', snapshot: { fields: FILE_FIELDS } }
  const made = await S.fileUploadAddress(db, request, { fieldId: 'f2', fileName: 'Site 1.jpg', size: 1000 }, 1764000000000)
  assert.equal(made.bucket, 'lead-form-files')
  assert.equal(made.token, 'tok')
  assert.ok(made.path.startsWith(`forms/${ORG}/${REQ}/f2/1764000000000-`) && made.path.endsWith('-Site_1.jpg'))
  assert.deepEqual(calls.filter((c) => c[0] === 'createBucket'), [['createBucket', 'lead-form-files', false]], 'private bucket')

  assert.match((await S.fileUploadAddress(db, request, { fieldId: 'f1', fileName: 'a.jpg', size: 10 })).error, /does not take a file/)
  assert.match((await S.fileUploadAddress(db, request, { fieldId: 'f2', fileName: 'a.exe', size: 10 })).error, /photo/)
  assert.equal((await S.fileUploadAddress(db, { ...request, status: 'filled' }, { fieldId: 'f2', fileName: 'a.jpg', size: 10 })).status, 409)
  assert.equal((await S.fileUploadAddress(db, { ...request, status: 'cancelled' }, { fieldId: 'f2', fileName: 'a.jpg', size: 10 })).status, 409)
})

test('Files: the team gets links that expire; a file that cannot be signed gets none', async () => {
  let asked = null
  const db = { storage: { from: () => ({ createSignedUrls: async (paths, seconds) => { asked = { paths, seconds }; return { data: [{ path: paths[0], signedUrl: 'https://x/signed' }, { path: paths[1], signedUrl: null, error: 'Object not found' }], error: null } } }) } }
  const links = await S.fileLinks(db, ['a/1-x-a.jpg', 'a/2-x-b.pdf', 'a/1-x-a.jpg'])
  assert.deepEqual(links, { 'a/1-x-a.jpg': 'https://x/signed' })
  assert.deepEqual(asked, { paths: ['a/1-x-a.jpg', 'a/2-x-b.pdf'], seconds: 3600 })
  assert.deepEqual(await S.fileLinks(db, []), {})
})
