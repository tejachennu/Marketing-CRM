'use client'

/**
 * Team → "Share new chats and leads": new ones go to the people picked here, one by one (lib/team-access.ts).
 * Managers and admins change it; everyone else sees how work is shared.
 */

import { useEffect, useState } from 'react'
import { Loader2, Repeat2 } from 'lucide-react'

type Kind = 'chats' | 'leads'
interface Share { on: boolean; members: string[] }
interface Settings { chats: Share; leads: Share }

const card = 'bg-white dark:bg-[#111b21] rounded-2xl border border-[#e3e8f2] dark:border-slate-800'

const WORDS: Record<Kind, { title: string; hint: string }> = {
  chats: { title: 'New chats', hint: 'A customer who writes for the first time goes to the next person. A customer with an open deal goes to that deal\'s owner.' },
  leads: { title: 'New leads', hint: 'Leads made by WhatsApp forms, the AI or other apps go to the person who has that customer\'s chat, else the next person.' },
}

export function AutoShareCard({ orgId, canEdit, onSaved }: { orgId: string; canEdit: boolean; onSaved: (text: string, tone?: 'success' | 'error') => void }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [team, setTeam] = useState<{ id: string; name: string }[]>([])
  const [saving, setSaving] = useState<Kind | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!orgId) return
    fetch(`/api/team/auto-assign?organizationId=${orgId}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || 'Could not load how work is shared.')
        setSettings(data.settings)
        setTeam(data.team || [])
      })
      .catch((err) => setError(err.message))
  }, [orgId])

  async function save(next: Settings, kind: Kind, done: string) {
    const before = settings
    setSettings(next)
    setSaving(kind)
    try {
      const res = await fetch('/api/team/auto-assign', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organizationId: orgId, ...next }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save.')
      setSettings(data.settings)
      onSaved(done)
    } catch (err: any) {
      setSettings(before)
      onSaved(err.message, 'error')
    } finally {
      setSaving(null)
    }
  }

  const names = new Map(team.map((t) => [t.id, t.name]))

  return (
    <div className={card}>
      <div className="px-4 sm:px-5 py-4 border-b border-[#eef1f6] dark:border-slate-800 flex items-start gap-3">
        <span className="h-10 w-10 shrink-0 rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] dark:text-emerald-300 flex items-center justify-center"><Repeat2 size={19} /></span>
        <div className="min-w-0">
          <h2 className="text-[17px] font-bold text-[#0E1B3D] dark:text-white">Share new chats and leads</h2>
          <p className="text-[14px] text-[#6B7894] mt-0.5">New work goes to the people you pick, one by one, so nobody misses a customer and nobody gets everything.</p>
        </div>
      </div>
      {error ? (
        <p className="px-4 sm:px-5 py-4 text-[14px] text-[#b91c1c]">{error}</p>
      ) : !settings ? (
        <div className="px-4 sm:px-5 py-6 flex items-center gap-2 text-[14px] text-[#6B7894]"><Loader2 size={16} className="animate-spin" /> Loading…</div>
      ) : (
        <div className="divide-y divide-[#eef1f6] dark:divide-slate-800">
          {(['chats', 'leads'] as Kind[]).map((kind) => {
            const share = settings[kind]
            const picked = new Set(share.members)
            const list = share.members.map((id) => names.get(id)).filter(Boolean) as string[]
            return (
              <div key={kind} className="px-4 sm:px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-[#0E1B3D] dark:text-white">{WORDS[kind].title}</h3>
                    <p className="text-[13.5px] text-[#4a5672] dark:text-slate-400 mt-0.5">
                      {share.on && list.length ? `Go to ${list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`}${list.length > 1 ? ', in turn' : ''}.` : 'Wait for someone to pick them up.'}
                    </p>
                    <p className="text-[12.5px] text-[#8a94a8] mt-1">{WORDS[kind].hint}</p>
                  </div>
                  <button type="button" role="switch" aria-checked={share.on} aria-label={`Share ${kind} automatically`}
                    disabled={!canEdit || saving !== null}
                    onClick={() => {
                      const on = !share.on
                      // Switching on with nobody picked: start with everyone who can reply
                      const members = on && share.members.length === 0 ? team.map((t) => t.id) : share.members
                      if (on && members.length === 0) { onSaved('Add a teammate who can reply first.', 'error'); return }
                      save({ ...settings, [kind]: { on, members } }, kind, on ? `New ${kind} will be shared in turn.` : `New ${kind} will wait for someone to pick them up.`)
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${share.on ? 'bg-[#008069]' : 'bg-[#d5ddeb] dark:bg-slate-700'}`}>
                    <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${share.on ? 'translate-x-6' : 'translate-x-1'}`} />
                  </button>
                </div>
                {share.on && (
                  <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`Who gets new ${kind}`}>
                    {team.map((person) => {
                      const on = picked.has(person.id)
                      return (
                        <button key={person.id} type="button" aria-pressed={on} disabled={!canEdit || saving !== null}
                          onClick={() => {
                            const members = on ? share.members.filter((id) => id !== person.id) : [...share.members, person.id]
                            if (members.length === 0) { onSaved(`Keep at least one person, or switch ${kind} sharing off.`, 'error'); return }
                            save({ ...settings, [kind]: { on: true, members } }, kind, on ? `${person.name} no longer gets new ${kind}.` : `${person.name} now gets new ${kind}.`)
                          }}
                          className={`min-h-9 px-3 rounded-lg border text-[13.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${on ? 'border-[#008069] bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-[#d5ddeb] dark:border-slate-700 text-[#4a5672] dark:text-slate-300 hover:border-[#8fcfbf]'}`}>
                          {person.name}
                        </button>
                      )
                    })}
                    {saving === kind && <Loader2 size={16} className="animate-spin text-[#6B7894] self-center" />}
                  </div>
                )}
              </div>
            )
          })}
          {!canEdit && <p className="px-4 sm:px-5 py-3 text-[13px] text-[#6B7894]">Managers and admins can change this.</p>}
        </div>
      )}
    </div>
  )
}
