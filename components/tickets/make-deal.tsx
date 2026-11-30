'use client'

/**
 * Turn a ticket into a Sales Pipeline deal for the same customer (the Tickets page and the inbox). Goes through
 * /api/tickets/to-deal, so the pipeline's own rules apply (stage, owner, value, one history), the chat is linked to
 * the deal, and the ticket is marked solved with "Made a deal: …" unless the person says not to.
 */

import { useEffect, useState } from 'react'
import { Briefcase, Loader2 } from 'lucide-react'
import { currencySymbol } from '@/lib/money'
import { api, Field, input, Modal, primaryButton, secondaryButton } from '../salon/ui'
import type { TicketStage, TicketTeamMember } from './shared'

const select = `${input} pr-8 cursor-pointer`

export function MakeDeal({ orgId, ticket, customer, me, canAssign, team, stages, onClose, onDone }: {
  orgId: string
  ticket: { id: string; subject: string }
  customer: string
  me: string | null
  canAssign: boolean
  /** Team and stages when the caller has them; else they are read here */
  team?: TicketTeamMember[] | null
  stages?: TicketStage[] | null
  onClose: () => void
  onDone: (result: { leadId: string; resolved: boolean }) => void
}) {
  const [teamList, setTeamList] = useState<TicketTeamMember[]>(team || [])
  const [stageList, setStageList] = useState<TicketStage[] | null>(stages || null)
  const [form, setForm] = useState({ title: `${customer}: ${ticket.subject}`.slice(0, 120), value: '', priority: 'medium', stageId: stages?.[0]?.id || '', owner: me || '', resolve: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (stages && team) return
    api(`/api/tickets?organizationId=${orgId}&view=list&limit=1&meta=1`)
      .then((data) => {
        setTeamList(data.team || [])
        setStageList(data.stages || [])
        setForm((f) => ({ ...f, stageId: f.stageId || data.stages?.[0]?.id || '' }))
      })
      .catch(() => setStageList([]))
  }, [orgId, stages, team])

  const save = async () => {
    if (!form.title.trim()) { setError('Give the deal a name.'); return }
    setBusy(true)
    setError('')
    try {
      const data = await api('/api/tickets/to-deal', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId, ticketId: ticket.id, title: form.title.trim(), value: form.value || null, priority: form.priority,
          pipeline_stage_id: form.stageId || null, assigned_to: canAssign ? (form.owner || null) : me, resolve: form.resolve,
        }),
      })
      onDone({ leadId: data.lead?.id, resolved: data.resolved !== false })
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Make a deal" subtitle={`For ${customer}`} icon={<Briefcase size={20} />} onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        <button type="button" onClick={save} disabled={busy} className={primaryButton}>{busy && <Loader2 size={16} className="animate-spin" />}Make the deal</button>
      </>}>
      <div className="space-y-3.5 pb-2">
        <p className="text-[14px] text-[#4a5672] dark:text-slate-400">The customer wants to buy something? Put it in the Sales Pipeline so it is followed up.</p>
        <Field label="Deal name">
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={120} className={input} />
        </Field>
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
          <Field label={`Value (${currencySymbol()})`} hint="If you know it">
            <input value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value.replace(/[^\d.]/g, '') })} inputMode="decimal" placeholder="0" className={input} />
          </Field>
          <Field label="How likely">
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={select}>
              <option value="high">Hot</option><option value="medium">Warm</option><option value="low">Cold</option>
            </select>
          </Field>
          <Field label="Stage">
            <select value={form.stageId} onChange={(e) => setForm({ ...form, stageId: e.target.value })} className={select} disabled={!stageList}>
              {!stageList && <option value="">Loading…</option>}
              {stageList?.length === 0 && <option value="">The first stage</option>}
              {(stageList || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          {canAssign && (
            <Field label="Who follows it up">
              <select value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} className={select}>
                <option value="">No one yet</option>
                {teamList.filter((m) => m.canReply).map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (you)` : m.name}</option>)}
              </select>
            </Field>
          )}
        </div>
        <label className="flex items-start gap-3 rounded-xl border border-[#e3e8f2] dark:border-slate-700 px-3.5 py-3 cursor-pointer">
          <input type="checkbox" checked={form.resolve} onChange={(e) => setForm({ ...form, resolve: e.target.checked })} className="mt-0.5 h-5 w-5 accent-[#008069] cursor-pointer" />
          <span className="text-[14.5px] text-[#0E1B3D] dark:text-slate-100">Mark the ticket solved<span className="block text-[13px] text-[#6B7894]">The deal carries on in the Sales Pipeline.</span></span>
        </label>
        {error && <p className="rounded-xl bg-[#fdf0f0] text-[#b91c1c] px-3.5 py-2.5 text-[14px] font-semibold">{error}</p>}
      </div>
    </Modal>
  )
}
