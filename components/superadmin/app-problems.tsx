'use client'

import { useCallback, useEffect, useState } from 'react'
import { Bug, ChevronDown, ChevronUp, Loader2, RefreshCw, Trash2 } from 'lucide-react'

/**
 * Super Admin → App problems: errors the phone app ran into, sent by the app itself (crash reporting in our own
 * hands, `lib/app-errors.ts`). One row per problem per workspace, with how many times and when last; tap one for
 * where in the code it happened. "Fixed" forgets it (it comes back if it happens again).
 */

type Problem = {
  id: string
  workspace: string
  kind: string
  message: string
  stack: string | null
  screen: string | null
  appVersion: string | null
  platform: string | null
  count: number
  firstSeenAt: string
  lastSeenAt: string
}

const card = 'bg-white dark:bg-[#111b21] rounded-2xl border border-[#e3e8f2] dark:border-slate-800'
const secondary = 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[#d5ddeb] dark:border-slate-700 text-[#0E1B3D] dark:text-slate-100 text-[14px] font-semibold hover:bg-[#f4f6fa] dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50'

function ago(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

export function AppProblems({ api }: { api: (path: string, init?: RequestInit) => Promise<any> }) {
  const [problems, setProblems] = useState<Problem[] | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const data = await api('/api/superadmin/app-errors')
      setProblems(data.errors || [])
    } catch (e: any) {
      setError(e?.message || 'Could not load.')
      setProblems((p) => p || [])
    }
  }, [api])

  useEffect(() => { load() }, [load])

  async function forget(id: string) {
    setBusy(id)
    try {
      await api(`/api/superadmin/app-errors?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      setProblems((list) => (list || []).filter((p) => p.id !== id))
    } catch (e: any) {
      setError(e?.message || 'Could not remove it.')
    } finally {
      setBusy(null)
    }
  }

  const last24 = (problems || []).filter((p) => Date.now() - Date.parse(p.lastSeenAt) < 86_400_000)

  return (
    <div className={card}>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 sm:px-5 py-4 border-b border-[#eef1f6] dark:border-slate-800">
        <div className="flex-1 min-w-0">
          <h2 className="text-[16px] font-bold text-[#0E1B3D] dark:text-white flex items-center gap-2"><Bug size={18} className="text-[#008069]" /> App problems</h2>
          <p className="text-[13.5px] text-[#6B7894] mt-0.5">
            Errors the phone app ran into, sent by the app itself. {problems ? (last24.length ? <span className="text-[#b91c1c] font-semibold">{last24.length} in the last 24 hours.</span> : 'None in the last 24 hours.') : ''}
          </p>
        </div>
        <button type="button" onClick={load} className={secondary}><RefreshCw size={15} /> Check again</button>
      </div>
      {error && <p className="px-5 py-3 text-[14px] text-[#b91c1c] bg-[#fdf0f0]">{error}</p>}
      {problems === null ? (
        <div className="flex justify-center py-14"><Loader2 className="animate-spin text-[#008069]" size={24} /></div>
      ) : problems.length === 0 ? (
        <p className="px-5 py-12 text-center text-[#6B7894] text-[14px]">No problems reported. The app sends one when something goes wrong on a phone.</p>
      ) : (
        <ul className="divide-y divide-[#eef1f6] dark:divide-slate-800">
          {problems.map((p) => {
            const expanded = open === p.id
            const recent = Date.now() - Date.parse(p.lastSeenAt) < 86_400_000
            return (
              <li key={p.id} className="px-4 sm:px-5 py-3.5">
                <button type="button" onClick={() => setOpen(expanded ? null : p.id)} className="w-full text-left flex items-start gap-3 cursor-pointer">
                  <span className={`mt-1 h-2.5 w-2.5 rounded-full shrink-0 ${recent ? 'bg-[#b91c1c]' : 'bg-[#d5ddeb]'}`} aria-hidden />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white break-words">{p.message}</span>
                    <span className="block text-[13px] text-[#6B7894] mt-0.5">
                      {p.workspace} · {p.count === 1 ? 'once' : `${p.count} times`} · last {ago(p.lastSeenAt)}
                      {p.screen ? ` · ${p.screen}` : ''}{p.appVersion ? ` · app ${p.appVersion}` : ''}
                    </span>
                  </span>
                  {expanded ? <ChevronUp size={18} className="text-[#8a94a8] shrink-0" /> : <ChevronDown size={18} className="text-[#8a94a8] shrink-0" />}
                </button>
                {expanded && (
                  <div className="mt-3 ml-5 space-y-3">
                    {p.stack ? (
                      <pre className="text-[12px] leading-5 bg-[#f4f6fa] dark:bg-[#0b141a] text-[#4a5672] dark:text-slate-300 rounded-xl p-3 overflow-x-auto whitespace-pre max-h-72">{p.stack}</pre>
                    ) : (
                      <p className="text-[13px] text-[#6B7894]">No code lines came with it.</p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-[13px] text-[#6B7894]">
                      <span>First seen {ago(p.firstSeenAt)}{p.platform ? ` · ${p.platform}` : ''} · {p.kind}</span>
                      <button type="button" onClick={() => forget(p.id)} disabled={busy === p.id} className={`${secondary} h-9 ml-auto`}>
                        {busy === p.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />} Fixed, remove it
                      </button>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
