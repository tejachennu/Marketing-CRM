/**
 * AI phone calling (Super Admin prototype): database, the Sarvam Voice Agents call, and the dialer.
 *
 * Dialer: a run's people wait as `queued`; `advanceRun` keeps at most CALLS_AT_ONCE `calling` (Sarvam's
 * Pay-as-you-go limit) by starting the next ones. It runs when the admin starts the run, every few seconds while the
 * Super Admin page is open (`tick`), and after every result from Sarvam's webhook, so no scheduler is needed.
 *
 * Env (names only; values in Vercel): SARVAM_AGENTS_API_KEY, SARVAM_ORG_ID, SARVAM_WORKSPACE_ID, SARVAM_AGENT_ID,
 * SARVAM_AGENT_VERSION, SARVAM_CONNECTION_ID, SARVAM_AGENT_PHONE, AI_CALL_WEBHOOK_SECRET, NEXT_PUBLIC_APP_URL.
 */
import { createAutoSetup, isMissingSchemaError, runMigrationSql } from '../schema-setup'
import { platformAiKey } from '../ai-access'
import { MODEL } from '../salon/chat'
import {
  CALLS_AT_ONCE, CALL_TIMEOUT_MS, FINISHED, agentVariables, answersPrompt, readAnswers, runCounts,
  type CallResult, type PersonRow, type RunInput,
} from './rules'

/** supabase/migrations/20261224_ai_calls.sql word for word. */
export const AI_CALLS_SQL = `-- AI phone calling (Super Admin): calling lists and one row per person called. Safe to run more than once.
-- The app runs it on its own when first needed.
CREATE TABLE IF NOT EXISTS ai_call_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'English',
  greeting TEXT,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES ai_call_runs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  attempt_id TEXT,
  interaction_id TEXT,
  duration_seconds INTEGER,
  failure_reason TEXT,
  transcript JSONB,
  variables JSONB,
  answers JSONB,
  summary TEXT,
  interested TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_calls_run ON ai_calls(run_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_calls_attempt ON ai_calls(attempt_id) WHERE attempt_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_calls_person ON ai_calls(run_id, phone);

-- Server only: no one reads these with the public key
ALTER TABLE ai_call_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_calls ENABLE ROW LEVEL SECURITY;
NOTIFY pgrst, 'reload schema';
`
export const AI_CALLS_LOCK = 724519051
export const aiCallsSchemaSetup = createAutoSetup('AI calls', (connectionString) => runMigrationSql(connectionString, AI_CALLS_SQL, AI_CALLS_LOCK))

export async function withAiCallsSchema(step: () => PromiseLike<any>, setup: { ensure: () => Promise<boolean> } = aiCallsSchemaSetup): Promise<any> {
  const first = await step()
  if (!isMissingSchemaError(first.error, /ai_call_runs|ai_calls/)) return first
  if (!(await setup.ensure())) return first
  return step()
}

type Fetcher = typeof fetch

// ── Sarvam ──────────────────────────────────────────────────────────────────

const SARVAM_ENV = ['SARVAM_AGENTS_API_KEY', 'SARVAM_ORG_ID', 'SARVAM_WORKSPACE_ID', 'SARVAM_AGENT_ID', 'SARVAM_CONNECTION_ID', 'SARVAM_AGENT_PHONE', 'AI_CALL_WEBHOOK_SECRET'] as const

/** What is still missing before calls can be placed (names of environment variables), empty when ready. */
export function callingSetupMissing(env: Record<string, string | undefined> = process.env): string[] {
  const missing: string[] = SARVAM_ENV.filter((name) => !String(env[name] || '').trim())
  if (!String(env.NEXT_PUBLIC_APP_URL || '').trim()) missing.push('NEXT_PUBLIC_APP_URL')
  return missing
}

/** The webhook Sarvam posts each call's result to (the secret checks it is really Sarvam, since its webhook is unsigned). */
export function webhookUrl(env: Record<string, string | undefined> = process.env): string {
  const base = String(env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')
  return `${base}/api/webhooks/ai-calls?token=${encodeURIComponent(String(env.AI_CALL_WEBHOOK_SECRET || ''))}`
}

/** Ask Sarvam to call one person. Returns Sarvam's attempt id, or a plain error. */
export async function placeSarvamCall(
  run: RunInput & { id: string },
  person: PersonRow & { id: string },
  fetcher: Fetcher = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<{ attemptId: string } | { error: string }> {
  const missing = callingSetupMissing(env)
  if (missing.length) return { error: `Calling is not set up yet. Add in Vercel: ${missing.join(', ')}.` }
  const url = `https://apps.sarvam.ai/api/outbounds/v1/orgs/${encodeURIComponent(String(env.SARVAM_ORG_ID))}/workspaces/${encodeURIComponent(String(env.SARVAM_WORKSPACE_ID))}/outbounds`
  const version = Number(env.SARVAM_AGENT_VERSION)
  const variables = agentVariables(run, person)
  const body = {
    app_config: {
      app_id: env.SARVAM_AGENT_ID,
      ...(Number.isFinite(version) && version > 0 ? { app_version: version } : {}),
      connection_config: { connection_id: env.SARVAM_CONNECTION_ID, agent_phone_number: env.SARVAM_AGENT_PHONE },
      agent_variables: variables,
      app_overrides: { initial_language_name: run.language, ...(run.greeting ? { initial_bot_message: variables.greeting } : {}) },
    },
    user_config: { user_phone_number: person.phone },
    webhook_config: { url: webhookUrl(env), metadata: { run_id: run.id, call_id: person.id } },
  }
  try {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': String(env.SARVAM_AGENTS_API_KEY) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok || !data?.attempt_id) {
      const why = data?.detail?.message || data?.detail || data?.message || data?.error || `Sarvam answered ${res.status}`
      return { error: typeof why === 'string' ? why.slice(0, 300) : `Sarvam answered ${res.status}` }
    }
    return { attemptId: String(data.attempt_id) }
  } catch (error: any) {
    return { error: error?.name === 'TimeoutError' ? 'Sarvam did not answer in time.' : 'Sarvam could not be reached.' }
  }
}

// ── Runs ────────────────────────────────────────────────────────────────────

const RUN_COLUMNS = 'id, title, language, greeting, questions, status, created_at, updated_at'
const CALL_COLUMNS = 'id, run_id, name, phone, status, attempt_id, duration_seconds, failure_reason, transcript, variables, answers, summary, interested, started_at, finished_at'

export async function createRun(db: any, run: RunInput, people: PersonRow[], createdBy: string | null) {
  const made = await withAiCallsSchema(() => db.from('ai_call_runs').insert({ ...run, status: 'draft', created_by: createdBy }).select(RUN_COLUMNS).single())
  if (made.error || !made.data) return { error: made.error?.message || 'The list could not be saved.' }
  for (let i = 0; i < people.length; i += 200) {
    const { error } = await db.from('ai_calls').insert(people.slice(i, i + 200).map((p) => ({ run_id: made.data.id, name: p.name, phone: p.phone, status: 'queued' })))
    if (error) {
      await db.from('ai_call_runs').delete().eq('id', made.data.id)
      return { error: 'The people could not be saved. Please try again.' }
    }
  }
  return { run: made.data }
}

export async function listRuns(db: any) {
  const runs = await withAiCallsSchema(() => db.from('ai_call_runs').select(RUN_COLUMNS).order('created_at', { ascending: false }).limit(50))
  if (runs.error) return { runs: [], error: runs.error.message }
  const ids = (runs.data || []).map((r: any) => r.id)
  const calls = ids.length ? await db.from('ai_calls').select('run_id, status').in('run_id', ids) : { data: [] }
  return {
    runs: (runs.data || []).map((r: any) => ({ ...r, counts: runCounts((calls.data || []).filter((c: any) => c.run_id === r.id)) })),
  }
}

export async function loadRun(db: any, runId: string) {
  const run = await withAiCallsSchema(() => db.from('ai_call_runs').select(RUN_COLUMNS).eq('id', runId).maybeSingle())
  if (run.error || !run.data) return null
  const { data: calls } = await db.from('ai_calls').select(CALL_COLUMNS).eq('run_id', runId).order('created_at', { ascending: true }).limit(1000)
  return { run: run.data, calls: calls || [], counts: runCounts(calls || []) }
}

export async function setRunStatus(db: any, runId: string, status: 'running' | 'paused' | 'done') {
  await db.from('ai_call_runs').update({ status, updated_at: new Date().toISOString() }).eq('id', runId)
}

/** Put failed / unanswered / busy people of a run back in the queue. */
export async function retryRun(db: any, runId: string) {
  const { data } = await db
    .from('ai_calls')
    .update({ status: 'queued', attempt_id: null, failure_reason: null, started_at: null, finished_at: null, updated_at: new Date().toISOString() })
    .eq('run_id', runId)
    .in('status', ['no_answer', 'busy', 'failed'])
    .select('id')
  return (data || []).length
}

/**
 * Keep the run dialing: calls stuck longer than CALL_TIMEOUT_MS are marked failed, then the next queued people are
 * called until CALLS_AT_ONCE are in progress. A person is claimed (queued → calling) before Sarvam is asked, so two
 * ticks at the same moment never call the same person twice.
 */
export async function advanceRun(db: any, runId: string, fetcher: Fetcher = fetch, now = Date.now()) {
  const loaded = await loadRun(db, runId)
  if (!loaded) return { started: 0, error: 'This list was not found.' }
  const { run, calls } = loaded
  const stale = calls.filter((c: any) => c.status === 'calling' && c.started_at && now - Date.parse(c.started_at) > CALL_TIMEOUT_MS)
  for (const c of stale) {
    await db.from('ai_calls').update({ status: 'failed', failure_reason: 'No result came back from Sarvam.', finished_at: new Date(now).toISOString() }).eq('id', c.id).eq('status', 'calling')
  }
  if (run.status !== 'running') return { started: 0 }
  const busy = calls.filter((c: any) => c.status === 'calling').length - stale.length
  const queued = calls.filter((c: any) => c.status === 'queued')
  if (!queued.length && busy <= 0) {
    await setRunStatus(db, runId, 'done')
    return { started: 0, done: true }
  }
  let started = 0
  const problems: string[] = []
  for (const person of queued.slice(0, Math.max(0, CALLS_AT_ONCE - busy))) {
    const claimed = await db.from('ai_calls').update({ status: 'calling', started_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString() }).eq('id', person.id).eq('status', 'queued').select('id')
    if (!claimed.data?.length) continue
    const placed = await placeSarvamCall({ ...run, questions: run.questions || [] }, person, fetcher)
    if ('error' in placed) {
      problems.push(placed.error)
      await db.from('ai_calls').update({ status: 'failed', failure_reason: placed.error, finished_at: new Date(now).toISOString() }).eq('id', person.id)
      // Setup problems would fail every person the same way: pause instead of burning through the list
      if (/not set up|401|403|Unauthori|invalid api key/i.test(placed.error)) {
        await setRunStatus(db, runId, 'paused')
        return { started, error: placed.error }
      }
      continue
    }
    await db.from('ai_calls').update({ attempt_id: placed.attemptId }).eq('id', person.id)
    started++
  }
  return { started, ...(problems.length ? { error: problems[0] } : {}) }
}

/** Sarvam's result for one call: saved once, answers and a summary made from the transcript, then the run moves on. */
export async function saveCallResult(db: any, result: CallResult, fetcher: Fetcher = fetch, now = Date.now()) {
  const found = await withAiCallsSchema(() => db.from('ai_calls').select('id, run_id, status').eq('attempt_id', result.attemptId).maybeSingle())
  const call = found.data
  if (!call) return { saved: false }
  // A repeated delivery of a result already saved changes nothing
  if (FINISHED.includes(call.status)) return { saved: false, runId: call.run_id }
  const { data: run } = await db.from('ai_call_runs').select('questions').eq('id', call.run_id).maybeSingle()
  const questions: string[] = Array.isArray(run?.questions) ? run.questions : []
  let extracted: ReturnType<typeof readAnswers> = { answers: {}, summary: null, interested: null }
  if (result.status === 'connected' && result.transcript.length) extracted = await summarise(db, questions, result, fetcher)
  await db
    .from('ai_calls')
    .update({
      status: result.status,
      duration_seconds: result.durationSeconds,
      failure_reason: result.failureReason,
      transcript: result.transcript,
      variables: result.variables,
      interaction_id: result.interactionId,
      answers: extracted.answers,
      summary: extracted.summary,
      interested: extracted.interested ?? (typeof result.variables?.interested === 'string' ? String(result.variables.interested) : null),
      finished_at: new Date(now).toISOString(),
      updated_at: new Date(now).toISOString(),
    })
    .eq('id', call.id)
  return { saved: true, runId: call.run_id }
}

async function summarise(db: any, questions: string[], result: CallResult, fetcher: Fetcher) {
  const empty = { answers: {}, summary: null, interested: null }
  const key = await platformAiKey(db).catch(() => '')
  if (!key) return empty
  try {
    const res = await fetcher('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: MODEL,
        response_format: { type: 'json_object' },
        temperature: 0,
        messages: [{ role: 'user', content: answersPrompt({ questions }, result.transcript) }],
      }),
      signal: AbortSignal.timeout(25_000),
    })
    const data: any = await res.json().catch(() => ({}))
    return readAnswers(data?.choices?.[0]?.message?.content, questions)
  } catch {
    return empty
  }
}
