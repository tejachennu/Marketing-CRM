require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const R = require('../lib/ai-calls/rules.ts')
const S = require('../lib/ai-calls/store.ts')
const { salonDb } = require('./salon-fake-db.cjs')

const ENV = {
  SARVAM_AGENTS_API_KEY: 'k', SARVAM_ORG_ID: 'org', SARVAM_WORKSPACE_ID: 'ws', SARVAM_AGENT_ID: 'agent', SARVAM_AGENT_VERSION: '3',
  SARVAM_CONNECTION_ID: 'conn', SARVAM_AGENT_PHONE: '+918000000000', AI_CALL_WEBHOOK_SECRET: 'x'.repeat(24), NEXT_PUBLIC_APP_URL: 'https://app.example.com/',
}

test('the migration file is the SQL the app runs', () => {
  assert.equal(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261224_ai_calls.sql'), 'utf8'), S.AI_CALLS_SQL)
  assert.equal(S.AI_CALLS_LOCK, 724519051)
})

test('Indian mobile numbers in every common shape; others refused', () => {
  for (const raw of ['9848012345', '98480 12345', '+91 98480 12345', '919848012345', '09848012345', '+91-98480-12345']) assert.equal(R.indianMobile(raw), '+919848012345', raw)
  for (const raw of ['12345', '5848012345', '+1 415 555 0100', '', null, '98480123456']) assert.equal(R.indianMobile(raw), null, String(raw))
})

test('people from pasted lines or a CSV with headings; duplicates and bad lines left out', () => {
  const pasted = R.readPeople('Ravi Kumar, 98480 12345\n+91 91234 56789 Sita\nnot a number\nRavi again, 9848012345\n\n7000000001')
  assert.deepEqual(pasted.people, [
    { name: 'Ravi Kumar', phone: '+919848012345' },
    { name: 'Sita', phone: '+919123456789' },
    { name: 'there', phone: '+917000000001' },
  ])
  assert.equal(pasted.problems.length, 1)
  const csv = R.readPeople('Phone,Full name,City\n"98480 12345","Asha, R",Hyderabad\n9123456789,Gopi,Vizag')
  assert.deepEqual(csv.people.map((p) => [p.name, p.phone]), [['Asha, R', '+919848012345'], ['Gopi', '+919123456789']])
  const many = R.readPeople(Array.from({ length: R.MAX_ROWS + 3 }, (_, i) => `P${i}, 9${String(100000000 + i)}`).join('\n'))
  assert.equal(many.people.length, R.MAX_ROWS)
  assert.match(many.problems.at(-1), /Only the first/)
})

test('a run needs a name and 1–8 questions; language falls back to English', () => {
  assert.equal(R.cleanRun({ questions: 'a' }).error, 'Give this calling list a name.')
  assert.match(R.cleanRun({ title: 'T', questions: '\n \n' }).error, /at least one question/)
  assert.match(R.cleanRun({ title: 'T', questions: Array(9).fill('q') }).error, /8 questions/)
  const ok = R.cleanRun({ title: ' Week 1 ', language: 'Klingon', questions: 'Do you run a shop?\n\n What kind? ' })
  assert.deepEqual(ok.run, { title: 'Week 1', language: 'English', greeting: '', questions: ['Do you run a shop?', 'What kind?'] })
  assert.equal(R.cleanRun({ title: 'T', language: 'Telugu', questions: 'q' }).run.language, 'Telugu')
  const vars = R.agentVariables(ok.run, { name: 'Ravi', phone: '+919848012345' })
  assert.equal(vars.questions, '1. Do you run a shop?\n2. What kind?')
  assert.match(vars.greeting, /Ravi/)
})

test("Sarvam's webhook is read safely", () => {
  const r = R.readSarvamWebhook({ attempt_id: 'a1', status: 'connected', duration: 74.6, interaction_transcript: [{ role: 'agent', en_text: 'Hello' }, { role: 'user', en_text: 'Yes tell me' }, { role: 'user', en_text: '' }], final_agent_variables: { interested: 'yes' }, interaction_id: 'i1' })
  assert.deepEqual(r, { attemptId: 'a1', status: 'connected', durationSeconds: 75, failureReason: null, transcript: [{ role: 'ai', text: 'Hello' }, { role: 'person', text: 'Yes tell me' }], variables: { interested: 'yes' }, interactionId: 'i1' })
  assert.equal(R.readSarvamWebhook({ attempt_id: 'a2', status: 'no_answer' }).status, 'no_answer')
  assert.equal(R.readSarvamWebhook({ attempt_id: 'a3', status: 'weird' }).status, 'failed')
  assert.equal(R.readSarvamWebhook({ status: 'connected' }), null)
})

test('answers from the model: only the asked questions, never throws on bad JSON', () => {
  const qs = ['Do you run a business?', 'Best time?']
  assert.deepEqual(R.readAnswers('{"answers":{"Do you run a business?":"Yes, a salon","Other":"x"},"summary":"Salon owner, wants demo","interested":"yes"}', qs), {
    answers: { 'Do you run a business?': 'Yes, a salon', 'Best time?': null }, summary: 'Salon owner, wants demo', interested: 'yes',
  })
  assert.deepEqual(R.readAnswers('not json', qs), { answers: { 'Do you run a business?': null, 'Best time?': null }, summary: null, interested: null })
  assert.match(R.answersPrompt({ questions: qs }, [{ role: 'person', text: 'hi' }]), /Person: hi/)
})

test('results CSV quotes commas and new lines', () => {
  const csv = R.resultsCsv(['Q1'], [{ name: 'Asha, R', phone: '+91', status: 'connected', duration_seconds: 60, interested: 'yes', answers: { Q1: 'line1\nline2' }, summary: 'ok' }])
  assert.equal(csv.split('\n')[0], 'Name,Phone,Result,Seconds,Interested,Q1,Summary')
  assert.match(csv, /"Asha, R",\+91,Talked,60,yes,"line1\nline2",ok/)
})

test('setup check names what is missing; the webhook carries the secret', () => {
  assert.deepEqual(S.callingSetupMissing(ENV), [])
  assert.deepEqual(S.callingSetupMissing({ ...ENV, SARVAM_AGENT_ID: '', NEXT_PUBLIC_APP_URL: '' }), ['SARVAM_AGENT_ID', 'NEXT_PUBLIC_APP_URL'])
  assert.equal(S.webhookUrl(ENV), `https://app.example.com/api/webhooks/ai-calls?token=${'x'.repeat(24)}`)
})

function sarvamFake(log, answer = (i) => ({ attempt_id: `att-${i}` })) {
  let n = 0
  return async (url, init) => {
    n++
    log.push({ url, body: JSON.parse(init.body), key: init.headers['X-API-Key'] })
    const data = answer(n)
    return { ok: !data.error, status: data.error ? 401 : 200, json: async () => data }
  }
}

test('the dialer calls at most 4 at once, never the same person twice, and finishes the run', async () => {
  const db = salonDb()
  const old = process.env
  process.env = { ...old, ...ENV }
  try {
    const people = Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, phone: `+91900000000${i}` }))
    const made = await S.createRun(db, { title: 'T', language: 'Telugu', greeting: '', questions: ['Q1'] }, people, 'admin')
    const runId = made.run.id
    const log = []
    await S.setRunStatus(db, runId, 'running')
    const first = await S.advanceRun(db, runId, sarvamFake(log))
    assert.equal(first.started, 4)
    assert.equal(log.length, 4)
    assert.equal(log[0].key, 'k')
    assert.equal(log[0].body.app_config.app_overrides.initial_language_name, 'Telugu')
    assert.equal(log[0].body.app_config.app_version, 3)
    assert.equal(log[0].body.user_config.user_phone_number, '+919000000000')
    assert.match(log[0].body.webhook_config.url, /\/api\/webhooks\/ai-calls\?token=/)
    // A second tick while 4 are on calls starts nobody
    assert.equal((await S.advanceRun(db, runId, sarvamFake(log))).started, 0)
    // A result arrives: saved once, a repeat changes nothing; then the next person is called
    const result = R.readSarvamWebhook({ attempt_id: 'att-1', status: 'no_answer' })
    assert.equal((await S.saveCallResult(db, result)).saved, true)
    assert.equal((await S.saveCallResult(db, result)).saved, false)
    const log2 = []
    assert.equal((await S.advanceRun(db, runId, sarvamFake(log2, (i) => ({ attempt_id: `b-${i}` })))).started, 1)
    // Everyone finishes → the run is done
    for (const c of db.tables.ai_calls) if (c.status === 'calling') await S.saveCallResult(db, R.readSarvamWebhook({ attempt_id: c.attempt_id, status: 'busy' }))
    await S.advanceRun(db, runId, sarvamFake([], (i) => ({ attempt_id: `c-${i}` })))
    for (const c of db.tables.ai_calls) if (c.status === 'calling') await S.saveCallResult(db, R.readSarvamWebhook({ attempt_id: c.attempt_id, status: 'busy' }))
    const end = await S.advanceRun(db, runId, sarvamFake([]))
    assert.equal(end.done, true)
    assert.equal(db.tables.ai_call_runs[0].status, 'done')
    assert.equal(new Set(db.tables.ai_calls.map((c) => c.attempt_id)).size, 6, 'each person called once')
    // Call again puts the unanswered / busy ones back in the queue
    assert.equal(await S.retryRun(db, runId), 6)
  } finally {
    process.env = old
  }
})

test('a set-up refusal from Sarvam pauses the run instead of failing everyone', async () => {
  const db = salonDb()
  const old = process.env
  process.env = { ...old, ...ENV }
  try {
    const made = await S.createRun(db, { title: 'T', language: 'English', greeting: '', questions: ['Q'] }, [{ name: 'A', phone: '+919000000001' }, { name: 'B', phone: '+919000000002' }], null)
    await S.setRunStatus(db, made.run.id, 'running')
    const out = await S.advanceRun(db, made.run.id, sarvamFake([], () => ({ error: 'Unauthorized' })))
    assert.equal(out.started, 0)
    assert.equal(db.tables.ai_call_runs[0].status, 'paused')
    assert.deepEqual(db.tables.ai_calls.map((c) => c.status).sort(), ['failed', 'queued'])
  } finally {
    process.env = old
  }
})

test('the webhook route checks the secret; Super Admin route is for super admins', () => {
  const hook = fs.readFileSync(path.join(__dirname, '../app/api/webhooks/ai-calls/route.ts'), 'utf8')
  assert.match(hook, /timingSafeEqual/)
  assert.match(hook, /want\.length < 16/)
  const admin = fs.readFileSync(path.join(__dirname, '../app/api/superadmin/ai-calls/route.ts'), 'utf8')
  assert.equal((admin.match(/checkSuperAdmin\(request\)/g) || []).length, 2)
})
