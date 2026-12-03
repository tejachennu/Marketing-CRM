/**
 * AI phone calling (Super Admin prototype): pure rules, no database and no network.
 *
 * Calls are placed by Sarvam Voice Agents (docs.sarvam.ai/voice-agents): an agent is set up once in Sarvam's dashboard
 * (voice, languages, prompt that uses the variables below, output variables for the answers). For each person we
 * call Sarvam's outbound API with the person's name, the run's greeting and questions as agent variables; Sarvam calls,
 * talks, and posts the result (status, duration, transcript, answers) to our webhook.
 */

export const CALL_LANGUAGES = [
  { value: 'English', label: 'English' },
  { value: 'Telugu', label: 'Telugu (తెలుగు)' },
  { value: 'Hindi', label: 'Hindi (हिंदी)' },
] as const
export type CallLanguage = (typeof CALL_LANGUAGES)[number]['value']

export const MAX_ROWS = 500
export const MAX_QUESTIONS = 8
/** Sarvam Pay-as-you-go allows 4 calls at once. */
export const CALLS_AT_ONCE = 4
/** A call Sarvam never reported back on is given up after this long. */
export const CALL_TIMEOUT_MS = 20 * 60_000

export type CallStatus = 'queued' | 'calling' | 'connected' | 'no_answer' | 'busy' | 'failed' | 'skipped'
export const FINISHED: CallStatus[] = ['connected', 'no_answer', 'busy', 'failed', 'skipped']

export const STATUS_WORDS: Record<CallStatus, string> = {
  queued: 'Waiting',
  calling: 'Calling…',
  connected: 'Talked',
  no_answer: 'No answer',
  busy: 'Busy',
  failed: 'Failed',
  skipped: 'Skipped',
}

export interface RunInput {
  title: string
  language: CallLanguage
  greeting: string
  questions: string[]
}

export interface PersonRow {
  name: string
  phone: string
}

/** An Indian mobile number as +91XXXXXXXXXX, or null. Accepts 10 digits, 0XXXXXXXXXX, 91XXXXXXXXXX, +91 with spaces. */
export function indianMobile(raw: unknown): string | null {
  let digits = String(raw ?? '').replace(/[^\d]/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (!/^[6-9]\d{9}$/.test(digits)) return null
  return `+91${digits}`
}

/** "Ravi, 98480 12345" lines or a CSV with a name and a phone column → people, plus the lines that could not be read. */
export function readPeople(text: unknown): { people: PersonRow[]; problems: string[] } {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const people: PersonRow[] = []
  const problems: string[] = []
  const seen = new Set<string>()
  let nameAt = 0
  let phoneAt = 1
  lines.forEach((line, i) => {
    const cells = splitCsvLine(line)
    // A heading row says which column is which
    if (i === 0 && cells.some((c) => /phone|mobile|number/i.test(c)) && !cells.some((c) => indianMobile(c))) {
      const p = cells.findIndex((c) => /phone|mobile|number/i.test(c))
      const n = cells.findIndex((c) => /name/i.test(c))
      phoneAt = p
      nameAt = n >= 0 ? n : p === 0 ? 1 : 0
      return
    }
    let phone = indianMobile(cells[phoneAt])
    let name = (cells[nameAt] || '').trim()
    // "98480 12345 Ravi" or a single number with no name
    if (!phone) {
      const found = cells.map(indianMobile).findIndex(Boolean)
      if (found >= 0) {
        phone = indianMobile(cells[found])
        // The name may share the cell with the number ("+91 91234 56789 Sita")
        name = [cells[found].replace(/\+?[\d][\d\s().-]{8,}\d/, ''), ...cells.filter((_, j) => j !== found)].join(' ').replace(/\s+/g, ' ').trim()
      }
    }
    if (!phone) {
      problems.push(`Line ${i + 1}: no Indian mobile number ("${line.slice(0, 40)}")`)
      return
    }
    if (seen.has(phone)) return
    seen.add(phone)
    people.push({ name: name.slice(0, 80) || 'there', phone })
  })
  if (people.length > MAX_ROWS) {
    problems.push(`Only the first ${MAX_ROWS} people are kept (the list had ${people.length}).`)
    people.length = MAX_ROWS
  }
  return { people, problems }
}

function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++ } else quoted = !quoted
    } else if ((ch === ',' || ch === '\t' || ch === ';') && !quoted) {
      out.push(cur.trim()); cur = ''
    } else cur += ch
  }
  out.push(cur.trim())
  return out
}

/** A new run from the form, checked. */
export function cleanRun(body: any): { run: RunInput } | { error: string } {
  const title = String(body?.title ?? '').trim().slice(0, 80)
  if (!title) return { error: 'Give this calling list a name.' }
  const language = (CALL_LANGUAGES.find((l) => l.value === body?.language)?.value || 'English') as CallLanguage
  const greeting = String(body?.greeting ?? '').trim().slice(0, 400)
  const questions = (Array.isArray(body?.questions) ? body.questions : String(body?.questions ?? '').split(/\r?\n/))
    .map((q: unknown) => String(q ?? '').trim())
    .filter(Boolean)
    .map((q: string) => q.slice(0, 200))
  if (!questions.length) return { error: 'Write at least one question for the AI to ask.' }
  if (questions.length > MAX_QUESTIONS) return { error: `Keep it to ${MAX_QUESTIONS} questions or fewer: long calls lose people.` }
  return { run: { title, language, greeting, questions } }
}

/** What Sarvam's agent gets for one person (used in the agent's prompt as {name}, {greeting}, {questions}). */
export function agentVariables(run: RunInput, person: PersonRow): Record<string, string> {
  return {
    name: person.name,
    greeting: run.greeting || `Hello ${person.name}, this is an AI assistant calling from Magnetora AI.`,
    questions: run.questions.map((q, i) => `${i + 1}. ${q}`).join('\n'),
  }
}

export interface CallResult {
  attemptId: string
  status: CallStatus
  durationSeconds: number | null
  failureReason: string | null
  transcript: { role: string; text: string }[]
  variables: Record<string, unknown>
  interactionId: string | null
}

/** Sarvam's outbound webhook → our call result. Unknown statuses count as failed. */
export function readSarvamWebhook(body: any): CallResult | null {
  const attemptId = String(body?.attempt_id ?? '').trim()
  if (!attemptId) return null
  const raw = String(body?.status ?? '').toLowerCase()
  const status: CallStatus = raw === 'connected' || raw === 'completed' ? 'connected' : raw === 'no_answer' || raw === 'no-answer' ? 'no_answer' : raw === 'busy' ? 'busy' : 'failed'
  const duration = Number(body?.duration)
  const transcript = (Array.isArray(body?.interaction_transcript) ? body.interaction_transcript : [])
    .map((t: any) => ({ role: String(t?.role ?? '').toLowerCase() === 'user' ? 'person' : 'ai', text: String(t?.en_text ?? t?.text ?? '').trim() }))
    .filter((t: { text: string }) => t.text)
  const variables = body?.final_agent_variables && typeof body.final_agent_variables === 'object' ? body.final_agent_variables : {}
  return {
    attemptId,
    status,
    durationSeconds: Number.isFinite(duration) && duration >= 0 ? Math.round(duration) : null,
    failureReason: body?.failure_reason ? String(body.failure_reason).slice(0, 300) : null,
    transcript,
    variables,
    interactionId: body?.interaction_id ? String(body.interaction_id) : null,
  }
}

/** The OpenAI prompt that turns a transcript into answers to the run's questions and a one-line summary. */
export function answersPrompt(run: Pick<RunInput, 'questions'>, transcript: CallResult['transcript']): string {
  const lines = transcript.map((t) => `${t.role === 'person' ? 'Person' : 'AI'}: ${t.text}`).join('\n').slice(0, 12_000)
  return [
    'Below is a phone call between an AI caller and a person. Read it and return JSON only:',
    '{"answers": {"<question exactly as given>": "<the person\'s answer in a few plain words, or null if not answered>"}, "summary": "<one or two sentences: who they are, what they want, next step>", "interested": "yes" | "no" | "maybe" | null}',
    'Use only what the person said. Do not guess.',
    '',
    'Questions:',
    ...run.questions.map((q) => `- ${q}`),
    '',
    'Call:',
    lines || '(nothing was said)',
  ].join('\n')
}

/** The model's answer → answers / summary, never throwing. */
export function readAnswers(text: unknown, questions: string[]): { answers: Record<string, string | null>; summary: string | null; interested: string | null } {
  let parsed: any = {}
  try {
    parsed = JSON.parse(String(text ?? '').replace(/^```(?:json)?|```$/g, '').trim())
  } catch {
    parsed = {}
  }
  const answers: Record<string, string | null> = {}
  for (const q of questions) {
    const a = parsed?.answers?.[q]
    answers[q] = a === null || a === undefined || String(a).trim() === '' ? null : String(a).trim().slice(0, 300)
  }
  const interested = ['yes', 'no', 'maybe'].includes(String(parsed?.interested)) ? String(parsed.interested) : null
  return { answers, summary: parsed?.summary ? String(parsed.summary).trim().slice(0, 600) : null, interested }
}

/** Results as a CSV for download. */
export function resultsCsv(questions: string[], calls: any[]): string {
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = ['Name', 'Phone', 'Result', 'Seconds', 'Interested', ...questions, 'Summary']
  const rows = calls.map((c) => [
    c.name, c.phone, STATUS_WORDS[c.status as CallStatus] || c.status, c.duration_seconds ?? '', c.interested ?? '',
    ...questions.map((q) => c.answers?.[q] ?? ''), c.summary ?? '',
  ])
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\n')
}

/** Counts per status for a run's header. */
export function runCounts(calls: { status: string }[]): Record<CallStatus | 'total', number> {
  const counts: Record<string, number> = { total: calls.length }
  for (const s of Object.keys(STATUS_WORDS)) counts[s] = 0
  for (const c of calls) counts[c.status] = (counts[c.status] || 0) + 1
  return counts as Record<CallStatus | 'total', number>
}
