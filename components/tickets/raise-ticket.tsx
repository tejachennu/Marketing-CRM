'use client'

/**
 * Raise a ticket from a chat (the inbox): "this customer needs the service team". One open ticket per chat. It goes
 * to whoever has the chat unless a manager picks someone; it then shows on the Tickets page with the others.
 */

import { useEffect, useState } from 'react'
import { Loader2, TicketPlus } from 'lucide-react'
import { api, Field, input, Modal, primaryButton, secondaryButton, Toggle } from '../salon/ui'
import type { TicketItem, TicketTeamMember } from './shared'

export function RaiseTicket({ orgId, conversationId, customer, suggestion, me, canAssign, chatOwner, onClose, onDone }: {
  orgId: string
  conversationId: string
  customer: string
  /** The customer's last message, as a start for the subject */
  suggestion?: string
  me: string | null
  canAssign: boolean
  chatOwner?: string | null
  onClose: () => void
  onDone: (ticket: TicketItem, existing: boolean) => void
}) {
  const [subject, setSubject] = useState(String(suggestion || '').replace(/\s+/g, ' ').trim().slice(0, 120))
  const [urgent, setUrgent] = useState(false)
  const [owner, setOwner] = useState(chatOwner || '')
  const [team, setTeam] = useState<TicketTeamMember[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!canAssign) return
    api(`/api/tickets?organizationId=${orgId}&view=list&limit=1&meta=1`).then((data) => setTeam(data.team || [])).catch(() => setTeam([]))
  }, [orgId, canAssign])

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await api('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({ organizationId: orgId, conversationId, subject, priority: urgent ? 'urgent' : 'normal', assignedTo: canAssign ? (owner || null) : null }),
      })
      onDone(data.ticket, data.existing === true)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Raise a ticket" subtitle={`For ${customer}`} icon={<TicketPlus size={20} />} onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        <button type="button" onClick={save} disabled={busy || subject.trim().length < 3} className={primaryButton}>{busy && <Loader2 size={16} className="animate-spin" />}Raise ticket</button>
      </>}>
      <div className="space-y-3.5 pb-2">
        <p className="text-[14px] text-[#4a5672] dark:text-slate-400">For something your team must sort out and not forget: a refund, a complaint, a callback. It shows on the Tickets page until someone marks it solved.</p>
        <Field label="What does the customer need?">
          <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} placeholder="Like: Wants a refund for order 1042" className={input} autoFocus />
        </Field>
        {canAssign && (
          <Field label="Who handles it">
            <select value={owner} onChange={(e) => setOwner(e.target.value)} className={`${input} pr-8 cursor-pointer`}>
              <option value="">{chatOwner ? 'Whoever has the chat' : 'No one yet'}</option>
              {team.filter((m) => m.canReply).map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (you)` : m.name}</option>)}
            </select>
          </Field>
        )}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e3e8f2] dark:border-slate-700 px-3.5 py-3">
          <span className="text-[14.5px] text-[#0E1B3D] dark:text-slate-100">Urgent<span className="block text-[13px] text-[#6B7894]">Shows first, in red</span></span>
          <Toggle checked={urgent} onChange={setUrgent} label="Urgent" />
        </div>
        {error && <p className="rounded-xl bg-[#fdf0f0] text-[#b91c1c] px-3.5 py-2.5 text-[14px] font-semibold">{error}</p>}
      </div>
    </Modal>
  )
}
