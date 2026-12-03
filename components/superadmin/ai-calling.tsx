'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, ChevronRight, Download, Loader2, Pause, Phone, PhoneCall, Play, Plus, RotateCcw, Trash2, Upload } from 'lucide-react'
import { CALL_LANGUAGES, STATUS_WORDS, readPeople, type CallStatus } from '@/lib/ai-calls/rules'

type Api = (path: string, init?: RequestInit) => Promise<any>

const card = 'rounded-2xl border border-[#e3e8f2] dark:border-slate-800 bg-white dark:bg-slate-900'
const field = 'w-full rounded-xl border border-[#d5ddeb] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-[14px] text-[#0E1B3D] dark:text-slate-100 placeholder:text-[#8a94a8] focus:outline-none focus:ring-2 focus:ring-[#008069]/30'
const label = 'block text-[13px] font-semibold text-[#4a5672] dark:text-slate-300 mb-1.5'
const primary = 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#008069] hover:bg-[#006d5b] text-white text-[14px] font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
const secondary = 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[#d5ddeb] dark:border-slate-700 text-[#0E1B3D] dark:text-slate-100 text-[14px] font-semibold hover:bg-[#f4f6fa] dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50'

const STATUS_TONE: Record<string, string> = {
  queued: 'bg-[#eef1f6] text-[#4a5672]',
  calling: 'bg-[#e7f5f0] text-[#008069]',
  connected: 'bg-[#e8ecf5] text-[#0E1B3D]',
  no_answer: 'bg-[#eef1f6] text-[#6B7894]',
  busy: 'bg-[#eef1f6] text-[#6B7894]',
  failed: 'bg-[#fdf0f0] text-[#b91c1c]',
  skipped: 'bg-[#eef1f6] text-[#6B7894]',
}

const RUN_WORDS: Record<string, string> = { draft: 'Not started', running: 'Calling', paused: 'Paused', done: 'Finished' }

/** The prompt to paste into the Sarvam agent once; it reads the variables we send with every call. */
const AGENT_PROMPT = `You are a polite AI caller from Magnetora AI. Say clearly at the start that you are an AI assistant.
Talk to {name}. Start with: {greeting}
Ask these questions one by one, in simple words, and wait for each answer:
{questions}
Keep the call short (under 3 minutes). If they are busy, ask for a better time and end politely.
If they ask to stop or not to be called, apologise and end the call at once.`

export function AiCalling({ api }: { api: Api }) {
  const [runs, setRuns] = useState<any[]>([])
  const [missing, setMissing] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await api('/api/superadmin/ai-calls')
      setRuns(data.runs || [])
      setMissing(data.missing || [])
      setError(data.error || '')
    } catch (e: any) {
      setError(e?.message || 'Could not load the calling lists.')
    } finally {
      setLoading(false)
    }
  }, [api])
  useEffect(() => { void load() }, [load])

  if (openId) return <RunDetail api={api} runId={openId} ready={!missing.length} onBack={() => { setOpenId(null); void load() }} />

  return (
    <div className="space-y-4">
      <div className={`${card} p-4 sm:p-5`}>
        <div className="flex items-start gap-3">
          <span className="h-10 w-10 shrink-0 rounded-xl bg-[#e7f5f0] text-[#008069] flex items-center justify-center"><PhoneCall size={19} /></span>
          <div className="flex-1 min-w-0">
            <h2 className="text-[16px] font-bold text-[#0E1B3D] dark:text-white">AI calling <span className="ml-1 align-middle text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-md bg-[#eef1f6] text-[#4a5672]">Prototype</span></h2>
            <p className="text-[13.5px] text-[#6B7894] mt-0.5">Upload a list of people, write what the AI should ask, and it calls each one in English, Telugu or Hindi. Answers, a short summary and the full conversation are saved for every call.</p>
          </div>
          {!creating && <button type="button" onClick={() => setCreating(true)} className={`${primary} shrink-0`}><Plus size={16} /> New list</button>}
        </div>
        <p className="mt-3 text-[12.5px] text-[#6B7894] flex gap-1.5"><AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#4a5672]" /> Only call people who agreed to be contacted, between 9 am and 9 pm. The AI says it is an AI, and stops when someone asks not to be called.</p>
      </div>

      {missing.length > 0 && <SetupCard missing={missing} />}
      {error && <p className="rounded-xl bg-[#fdf0f0] text-[#b91c1c] px-4 py-3 text-[14px]">{error}</p>}
      {creating && <NewRun api={api} onCancel={() => setCreating(false)} onMade={(id) => { setCreating(false); setOpenId(id) }} />}

      {loading ? (
        <div className="flex justify-center py-14"><Loader2 className="animate-spin text-[#008069]" size={26} /></div>
      ) : runs.length === 0 ? (
        !creating && <div className={`${card} p-8 text-center text-[14px] text-[#6B7894]`}>No calling lists yet. Tap <strong>New list</strong> to make one.</div>
      ) : (
        <div className={`${card} divide-y divide-[#eef1f6] dark:divide-slate-800`}>
          {runs.map((r) => (
            <button key={r.id} type="button" onClick={() => setOpenId(r.id)} className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center gap-3 hover:bg-[#f4f6fa] dark:hover:bg-slate-800/60 cursor-pointer">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-[14.5px] text-[#0E1B3D] dark:text-white truncate">{r.title}</p>
                <p className="text-[12.5px] text-[#6B7894]">{r.language} · {r.counts?.total ?? 0} people · {r.counts?.connected ?? 0} talked · {new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
              </div>
              <span className={`text-[12px] font-bold px-2.5 h-7 inline-flex items-center rounded-lg ${r.status === 'running' ? 'bg-[#e7f5f0] text-[#008069]' : 'bg-[#eef1f6] text-[#4a5672]'}`}>{RUN_WORDS[r.status] || r.status}</span>
              <ChevronRight size={18} className="text-[#8a94a8] shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function SetupCard({ missing }: { missing: string[] }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className={`${card} p-4 sm:p-5 space-y-3`}>
      <h3 className="font-bold text-[15px] text-[#0E1B3D] dark:text-white">Set up calling once (Sarvam Voice Agents)</h3>
      <ol className="list-decimal pl-5 space-y-1.5 text-[13.5px] text-[#4a5672] dark:text-slate-300">
        <li>In Sarvam&apos;s dashboard (Voice Agents), make an agent with variables <code>name</code>, <code>greeting</code> and <code>questions</code>, and paste the prompt below. Add output variables for the answers you want (for example <code>interested</code> yes / no).</li>
        <li>Rent an Indian phone number from Sarvam (needs KYC) or connect Exotel, and link it to the agent.</li>
        <li>In Vercel, add: <span className="font-mono text-[12.5px] text-[#b91c1c]">{missing.join(', ')}</span>. <code>AI_CALL_WEBHOOK_SECRET</code> is any long random text (24+ letters); results come back to <code>/api/webhooks/ai-calls</code> by themselves.</li>
        <li>Deploy, then make a list with just your own number and start it to try a call.</li>
      </ol>
      <div className="relative">
        <pre className="whitespace-pre-wrap text-[12.5px] leading-relaxed rounded-xl bg-[#f4f6fa] dark:bg-slate-950 text-[#0E1B3D] dark:text-slate-200 p-3 pr-20">{AGENT_PROMPT}</pre>
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(AGENT_PROMPT); setCopied(true); setTimeout(() => setCopied(false), 1500) }} className="absolute top-2 right-2 text-[12.5px] font-semibold text-[#008069] px-2 py-1 rounded-lg hover:bg-white cursor-pointer">{copied ? 'Copied' : 'Copy'}</button>
      </div>
    </div>
  )
}

function NewRun({ api, onCancel, onMade }: { api: Api; onCancel: () => void; onMade: (id: string) => void }) {
  const [title, setTitle] = useState('')
  const [language, setLanguage] = useState('English')
  const [greeting, setGreeting] = useState('')
  const [questions, setQuestions] = useState('Do you run a business? What kind?\nDo you get customer messages on WhatsApp?\nWould you like a free demo of an AI WhatsApp assistant?\nWhat is a good time to call you back?')
  const [people, setPeople] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const preview = readPeople(people)

  async function pickFile(f: File | undefined) {
    if (!f) return
    if (f.size > 2_000_000) { setError('That file is too big. Use a CSV with name and phone (up to 500 people).'); return }
    setPeople(await f.text())
  }

  async function save() {
    setBusy(true)
    setError('')
    try {
      const data = await api('/api/superadmin/ai-calls', { method: 'POST', body: JSON.stringify({ action: 'create', title, language, greeting, questions, people }) })
      onMade(data.run.id)
    } catch (e: any) {
      setError(e?.message || 'The list could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`${card} p-4 sm:p-5 space-y-4`}>
      <h3 className="font-bold text-[15px] text-[#0E1B3D] dark:text-white">New calling list</h3>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="call-title">Name of this list</label>
          <input id="call-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Salons in Hyderabad, week 1" className={field} />
        </div>
        <div>
          <label className={label} htmlFor="call-lang">Language the AI starts in</label>
          <select id="call-lang" value={language} onChange={(e) => setLanguage(e.target.value)} className={field}>
            {CALL_LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className={label} htmlFor="call-greet">How the AI starts (optional)</label>
        <input id="call-greet" value={greeting} onChange={(e) => setGreeting(e.target.value)} placeholder="Hello {name}, this is an AI assistant calling from Magnetora AI. Do you have two minutes?" className={field} />
      </div>
      <div>
        <label className={label} htmlFor="call-q">Questions to ask (one per line, up to 8)</label>
        <textarea id="call-q" rows={5} value={questions} onChange={(e) => setQuestions(e.target.value)} className={field} />
      </div>
      <div>
        <div className="flex items-center gap-2 mb-1.5">
          <label className={`${label} mb-0 flex-1`} htmlFor="call-people">People to call (name, phone: one per line, or upload a CSV)</label>
          <input ref={file} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={(e) => void pickFile(e.target.files?.[0])} />
          <button type="button" onClick={() => file.current?.click()} className="text-[13px] font-semibold text-[#008069] inline-flex items-center gap-1 cursor-pointer"><Upload size={14} /> Upload CSV</button>
        </div>
        <textarea id="call-people" rows={5} value={people} onChange={(e) => setPeople(e.target.value)} placeholder={'Ravi Kumar, 98480 12345\nSita, +91 91234 56789'} className={`${field} font-mono text-[13px]`} />
        <p className="text-[12.5px] text-[#6B7894] mt-1">
          {preview.people.length} {preview.people.length === 1 ? 'person' : 'people'} ready
          {preview.problems.length > 0 && <span className="text-[#b91c1c]"> · {preview.problems.length} line{preview.problems.length === 1 ? '' : 's'} skipped: {preview.problems[0]}</span>}
        </p>
      </div>
      {error && <p className="rounded-xl bg-[#fdf0f0] text-[#b91c1c] px-3 py-2.5 text-[13.5px]">{error}</p>}
      <div className="flex flex-wrap gap-2 justify-end">
        <button type="button" onClick={onCancel} className={secondary}>Cancel</button>
        <button type="button" onClick={() => void save()} disabled={busy || !title.trim() || !preview.people.length} className={primary}>{busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />} Save list</button>
      </div>
    </div>
  )
}

function RunDetail({ api, runId, ready, onBack }: { api: Api; runId: string; ready: boolean; onBack: () => void }) {
  const [data, setData] = useState<any>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await api(`/api/superadmin/ai-calls?runId=${runId}`))
    } catch (e: any) {
      setError(e?.message || 'Could not load this list.')
    }
  }, [api, runId])
  useEffect(() => { void load() }, [load])

  // While calling, keep the dialer moving and the results fresh (no scheduler needed)
  const running = data?.run?.status === 'running'
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => {
      void api('/api/superadmin/ai-calls', { method: 'POST', body: JSON.stringify({ action: 'tick', runId }) }).catch(() => null).then(load)
    }, 8000)
    return () => clearInterval(timer)
  }, [running, api, runId, load])

  async function act(action: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(action)
    setError('')
    try {
      const res = await api('/api/superadmin/ai-calls', { method: 'POST', body: JSON.stringify({ action, runId }) })
      if (action === 'delete') { onBack(); return }
      if (res?.error) setError(res.error)
      await load()
    } catch (e: any) {
      setError(e?.message || 'That did not work.')
    } finally {
      setBusy('')
    }
  }

  async function downloadCsv() {
    const { authSessionManager } = await import('@/lib/auth-context')
    const token = authSessionManager.getSession()?.access_token
    const res = await fetch(`/api/superadmin/ai-calls?runId=${runId}&csv=1`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    if (!res.ok) { setError('The file could not be made.'); return }
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = `${(data?.run?.title || 'ai-calls').replace(/[^\w-]+/g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!data) {
    return (
      <div className="space-y-3">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#4a5672] cursor-pointer"><ArrowLeft size={16} /> All lists</button>
        {error ? <p className="rounded-xl bg-[#fdf0f0] text-[#b91c1c] px-4 py-3 text-[14px]">{error}</p> : <div className="flex justify-center py-14"><Loader2 className="animate-spin text-[#008069]" size={26} /></div>}
      </div>
    )
  }

  const { run, calls, counts } = data
  const finished = (counts.connected || 0) + (counts.no_answer || 0) + (counts.busy || 0) + (counts.failed || 0) + (counts.skipped || 0)
  const retryable = (counts.no_answer || 0) + (counts.busy || 0) + (counts.failed || 0)
  const questions: string[] = run.questions || []

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#4a5672] hover:text-[#0E1B3D] cursor-pointer"><ArrowLeft size={16} /> All lists</button>
      <div className={`${card} p-4 sm:p-5 space-y-3`}>
        <div className="flex flex-col sm:flex-row sm:items-start gap-3">
          <div className="flex-1 min-w-0">
            <h2 className="text-[17px] font-bold text-[#0E1B3D] dark:text-white">{run.title}</h2>
            <p className="text-[13px] text-[#6B7894]">{run.language} · {RUN_WORDS[run.status] || run.status} · {counts.total} people</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {running ? (
              <button type="button" onClick={() => void act('pause')} disabled={!!busy} className={secondary}>{busy === 'pause' ? <Loader2 size={16} className="animate-spin" /> : <Pause size={16} />} Pause</button>
            ) : (
              (counts.queued || 0) > 0 && (
                <button type="button" onClick={() => void act('start', `Start calling ${counts.queued} ${counts.queued === 1 ? 'person' : 'people'} now? Each connected minute is charged by Sarvam.`)} disabled={!!busy || !ready} title={ready ? '' : 'Finish the set-up first'} className={primary}>
                  {busy === 'start' ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />} {run.status === 'draft' ? 'Start calling' : 'Carry on'}
                </button>
              )
            )}
            {!running && retryable > 0 && <button type="button" onClick={() => void act('retry')} disabled={!!busy} className={secondary}><RotateCcw size={16} /> Call again ({retryable})</button>}
            <button type="button" onClick={() => void downloadCsv()} className={secondary}><Download size={16} /> Download</button>
            {!running && <button type="button" onClick={() => void act('delete', 'Delete this list and all its call results? This cannot be undone.')} disabled={!!busy} className={`${secondary} text-[#b91c1c]`} aria-label="Delete list"><Trash2 size={16} /></button>}
          </div>
        </div>
        <div className="h-2 rounded-full bg-[#eef1f6] dark:bg-slate-800 overflow-hidden"><div className="h-full bg-[#008069] transition-all" style={{ width: `${counts.total ? Math.round((finished / counts.total) * 100) : 0}%` }} /></div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#4a5672] dark:text-slate-300">
          <span><strong>{counts.connected || 0}</strong> talked</span>
          <span><strong>{counts.calling || 0}</strong> on a call</span>
          <span><strong>{counts.queued || 0}</strong> waiting</span>
          <span><strong>{(counts.no_answer || 0) + (counts.busy || 0)}</strong> no answer / busy</span>
          {(counts.failed || 0) > 0 && <span className="text-[#b91c1c]"><strong>{counts.failed}</strong> failed</span>}
        </div>
        {!ready && <p className="text-[13px] text-[#4a5672] flex gap-1.5"><AlertTriangle size={14} className="shrink-0 mt-0.5" /> Calling is not set up yet: see the steps on the list page.</p>}
        {error && <p className="rounded-xl bg-[#fdf0f0] text-[#b91c1c] px-3 py-2.5 text-[13.5px]">{error}</p>}
        <details className="text-[13px] text-[#4a5672] dark:text-slate-300">
          <summary className="cursor-pointer font-semibold">What the AI asks</summary>
          <ol className="list-decimal pl-5 mt-1.5 space-y-0.5">{questions.map((q) => <li key={q}>{q}</li>)}</ol>
        </details>
      </div>

      <div className={`${card} divide-y divide-[#eef1f6] dark:divide-slate-800`}>
        {calls.map((c: any) => {
          const isOpen = open === c.id
          const hasDetail = c.summary || c.transcript?.length || c.failure_reason || (c.answers && Object.values(c.answers).some(Boolean))
          return (
            <div key={c.id}>
              <button type="button" onClick={() => setOpen(isOpen ? null : c.id)} disabled={!hasDetail} className="w-full text-left px-4 sm:px-5 py-3 flex items-center gap-3 enabled:hover:bg-[#f4f6fa] dark:enabled:hover:bg-slate-800/60 enabled:cursor-pointer">
                <Phone size={15} className="text-[#8a94a8] shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] font-semibold text-[#0E1B3D] dark:text-white truncate">{c.name} <span className="font-normal text-[#6B7894]">· {c.phone}</span></p>
                  {c.summary && <p className="text-[12.5px] text-[#4a5672] dark:text-slate-300 truncate">{c.summary}</p>}
                </div>
                {c.duration_seconds != null && c.status === 'connected' && <span className="text-[12px] text-[#6B7894] shrink-0">{Math.floor(c.duration_seconds / 60)}:{String(c.duration_seconds % 60).padStart(2, '0')}</span>}
                <span className={`text-[12px] font-bold px-2.5 h-7 inline-flex items-center rounded-lg shrink-0 ${STATUS_TONE[c.status] || STATUS_TONE.queued}`}>{STATUS_WORDS[c.status as CallStatus] || c.status}</span>
                {hasDetail && <ChevronDown size={16} className={`text-[#8a94a8] shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />}
              </button>
              {isOpen && (
                <div className="px-4 sm:px-5 pb-4 space-y-3 text-[13.5px]">
                  {c.failure_reason && <p className="text-[#b91c1c]">{c.failure_reason}</p>}
                  {c.interested && <p><span className="font-semibold text-[#0E1B3D] dark:text-white">Interested:</span> {c.interested}</p>}
                  {c.answers && Object.keys(c.answers).length > 0 && (
                    <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-2">
                      {Object.entries(c.answers).map(([q, a]) => (
                        <div key={q}><dt className="text-[12.5px] text-[#6B7894]">{q}</dt><dd className="text-[#0E1B3D] dark:text-slate-100">{(a as string) || '—'}</dd></div>
                      ))}
                    </dl>
                  )}
                  {c.transcript?.length > 0 && (
                    <div className="rounded-xl bg-[#f4f6fa] dark:bg-slate-950 p-3 space-y-1.5 max-h-80 overflow-y-auto">
                      {c.transcript.map((t: any, i: number) => (
                        <p key={i}><span className={`font-semibold ${t.role === 'person' ? 'text-[#0E1B3D] dark:text-white' : 'text-[#008069]'}`}>{t.role === 'person' ? c.name : 'AI'}:</span> {t.text}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
