'use client'

/**
 * Forms on a deal (owner, 2 Dec 2026): send one of the business's forms to the customer, as a WhatsApp form or a link,
 * and see whether it was opened and filled, with the answers.
 */

import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronDown, ClipboardList, Copy, ExternalLink, FileText, Link2, Loader2, MessageCircle, Send } from 'lucide-react'
import { formMessage, REQUEST_STATUS_LABEL, type RequestStatus } from '@/lib/pipeline/forms-rules'
import { api, input, Modal, primaryButton, secondaryButton } from '../salon/ui'
import { personName, shortDate, timeAgo, type Deal, type TeamMember } from './shared'

type Flash = (tone: 'success' | 'error', text: string) => void

interface SentForm {
  id: string
  form_id: string | null
  name: string
  status: RequestStatus
  channel: 'link' | 'whatsapp'
  filled_via: 'web' | 'whatsapp' | null
  sent_at: string
  opened_at: string | null
  filled_at: string | null
  sent_by: string | null
  link: string
  answers: { id: string; label: string; value: string; files?: { name: string; url: string | null }[] }[]
  questions: number
}
interface FormChoice { id: string; name: string; fields: unknown[]; whatsapp: { state: string } }

const TONE: Record<RequestStatus, string> = {
  sent: 'bg-[#f4f6fa] text-[#0E1B3D] dark:bg-slate-800 dark:text-slate-100',
  opened: 'bg-[#f4f6fa] text-[#0E1B3D] dark:bg-slate-800 dark:text-slate-100',
  filled: 'bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300',
  cancelled: 'bg-[#f4f6fa] text-[#6B7894] dark:bg-slate-800 dark:text-slate-400',
}

export function DealForms({ orgId, deal, team, canWrite, flash, onHistoryChanged }: {
  orgId: string; deal: Deal; team: TeamMember[]; canWrite: boolean; flash: Flash; onHistoryChanged: () => void
}) {
  const [sent, setSent] = useState<SentForm[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sharing, setSharing] = useState<{ form: SentForm; note?: string } | null>(null)

  const load = useCallback(async () => {
    try { setSent((await api(`/api/pipeline/leads/${deal.id}/forms?organizationId=${orgId}`)).requests || []) } catch { setSent([]) }
  }, [deal.id, orgId])
  useEffect(() => { load() }, [load])

  const filled = (sent || []).filter((f) => f.status === 'filled').length
  const waiting = (sent || []).filter((f) => f.status === 'sent' || f.status === 'opened').length

  return (
    <section className="rounded-2xl border border-[#e3e8f2] dark:border-slate-700 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-[#0E1B3D] dark:text-white"><ClipboardList size={16} className="text-[#008069]" /> Forms</h3>
          <p className="text-[13px] text-[#6B7894] truncate">{!sent ? 'Loading…' : !sent.length ? 'Ask the customer for details with a form' : [filled && `${filled} filled`, waiting && `${waiting} waiting`].filter(Boolean).join(' · ') || 'None waiting'}</p>
        </div>
        {canWrite && <button type="button" onClick={() => setSending(true)} className={`${secondaryButton} h-10 px-3 shrink-0`}><Send size={15} /> Send a form</button>}
      </div>

      {!!sent?.length && (
        <ul className="space-y-2">
          {sent.map((form) => {
            const expanded = open === form.id
            return (
              <li key={form.id} className="rounded-xl border border-[#eef1f6] dark:border-slate-800">
                <button type="button" onClick={() => setOpen(expanded ? null : form.id)} aria-expanded={expanded} className="w-full flex items-center gap-3 px-3 py-2.5 text-left cursor-pointer">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white truncate">{form.name}</span>
                    <span className="block text-[12.5px] text-[#6B7894] truncate">
                      {form.status === 'filled' && form.filled_at ? `Filled ${timeAgo(form.filled_at)}${form.filled_via === 'whatsapp' ? ' on WhatsApp' : ''}`
                        : form.status === 'opened' && form.opened_at ? `Opened ${timeAgo(form.opened_at)}, not filled yet`
                        : `${form.channel === 'whatsapp' ? 'WhatsApp form' : 'Link'} · sent ${shortDate(form.sent_at)}`}
                      {form.sent_by ? ` · ${personName(team, form.sent_by)}` : ''}
                    </span>
                  </span>
                  <span className={`shrink-0 h-6 px-2 rounded-full text-[12px] font-bold inline-flex items-center ${TONE[form.status]}`}>{REQUEST_STATUS_LABEL[form.status]}</span>
                  <ChevronDown size={16} className={`shrink-0 text-[#6B7894] transition-transform ${expanded ? 'rotate-180' : ''}`} />
                </button>
                {expanded && (
                  <div className="px-3 pb-3 space-y-3">
                    {form.status === 'filled' ? (
                      <dl className="rounded-xl bg-[#f6f8fc] dark:bg-slate-900 p-3 space-y-2">
                        {form.answers.map((row) => (
                          <div key={row.id} className="min-w-0">
                            <dt className="text-[12.5px] font-semibold text-[#6B7894]">{row.label}</dt>
                            {row.files ? (
                              <dd className="mt-1 flex flex-col gap-1.5">
                                {row.files.length ? row.files.map((file, n) => (
                                  // Private files: the link opens it for an hour (open the deal again for a fresh one)
                                  file.url ? (
                                    <a key={n} href={file.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 min-h-9 px-3 rounded-lg border border-[#d5ddeb] dark:border-slate-700 bg-white dark:bg-[#111b21] text-[14px] font-semibold text-[#008069] hover:border-[#8fcfbf] max-w-full">
                                      <FileText size={15} className="shrink-0" /><span className="truncate">{file.name}</span>
                                    </a>
                                  ) : <span key={n} className="text-[14px] text-[#6B7894] truncate">{file.name} (could not be opened)</span>
                                )) : <span className="text-[14.5px] text-[#8a94a8]">No file</span>}
                              </dd>
                            ) : (
                              <dd className="text-[14.5px] text-[#0E1B3D] dark:text-white whitespace-pre-line break-words">{row.value || <span className="text-[#8a94a8]">No answer</span>}</dd>
                            )}
                          </div>
                        ))}
                      </dl>
                    ) : (
                      <p className="text-[13.5px] text-[#4a5672] dark:text-slate-300">{form.status === 'cancelled' ? 'Cancelled: the link says the form is closed.' : `${form.questions} question${form.questions === 1 ? '' : 's'}. The deal updates by itself when it is filled.`}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {(form.status === 'sent' || form.status === 'opened') && canWrite && (
                        <button type="button" onClick={() => setSharing({ form })} className={`${secondaryButton} h-9 px-3 text-[14px]`}><Link2 size={15} /> Share again</button>
                      )}
                      <a href={form.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 h-9 px-2 text-[14px] font-semibold text-[#008069] hover:text-[#006d5b]"><ExternalLink size={15} /> Open the form</a>
                      {(form.status === 'sent' || form.status === 'opened') && canWrite && (
                        <CancelButton orgId={orgId} dealId={deal.id} form={form} flash={flash} onDone={(list) => { setSent(list); onHistoryChanged() }} />
                      )}
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {sending && (
        <SendForm orgId={orgId} deal={deal} flash={flash} onClose={() => setSending(false)}
          onDone={(list, made, note) => { setSent(list); setSending(false); setOpen(made.id); onHistoryChanged(); if (note !== undefined) setSharing({ form: made, note }) }} />
      )}
      {sharing && <ShareForm orgId={orgId} deal={deal} form={sharing.form} note={sharing.note} onClose={() => setSharing(null)} onShared={onHistoryChanged} />}
    </section>
  )
}

function CancelButton({ orgId, dealId, form, flash, onDone }: { orgId: string; dealId: string; form: SentForm; flash: Flash; onDone: (list: SentForm[]) => void }) {
  const [busy, setBusy] = useState(false)
  const cancel = async () => {
    if (!window.confirm(`Cancel "${form.name}"? The customer's link will say it is closed.`)) return
    setBusy(true)
    try {
      const result = await api(`/api/pipeline/leads/${dealId}/forms`, { method: 'POST', body: JSON.stringify({ organizationId: orgId, action: 'cancel', requestId: form.id }) })
      flash('success', 'Form cancelled.')
      onDone(result.requests || [])
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy(false)
    }
  }
  return <button type="button" onClick={cancel} disabled={busy} className="inline-flex items-center gap-1.5 h-9 px-2 rounded-lg text-[13.5px] font-semibold text-[#b91c1c] hover:bg-[#fdf0f0] dark:hover:bg-red-950/30 cursor-pointer">{busy && <Loader2 size={14} className="animate-spin" />}Cancel it</button>
}

// ── Pick a form and send it ─────────────────────────────────────────────────

function SendForm({ orgId, deal, flash, onClose, onDone }: {
  orgId: string; deal: Deal; flash: Flash; onClose: () => void; onDone: (list: SentForm[], made: SentForm, shareNote?: string) => void
}) {
  const [forms, setForms] = useState<FormChoice[] | null>(null)
  const [canManage, setCanManage] = useState(false)
  const [picked, setPicked] = useState('')
  const [busy, setBusy] = useState<'' | 'whatsapp' | 'link'>('')
  const [error, setError] = useState('')
  const phone = String(deal.contact?.whatsapp || deal.contact?.phone || '').replace(/\D/g, '')

  useEffect(() => {
    api(`/api/pipeline/forms?organizationId=${orgId}`).then((result) => {
      setForms(result.forms || []); setCanManage(Boolean(result.canManage))
      if (result.forms?.length === 1) setPicked(result.forms[0].id)
    }).catch((err) => { setForms([]); setError(err.message) })
  }, [orgId])

  const send = async (how: 'whatsapp' | 'link') => {
    if (!picked) return
    setBusy(how); setError('')
    try {
      const result = await api(`/api/pipeline/leads/${deal.id}/forms`, { method: 'POST', body: JSON.stringify({ organizationId: orgId, formId: picked, send: how }) })
      const made: SentForm = result.request
      if (how === 'link') { onDone(result.requests || [], made, ''); return }
      if (result.sent) {
        flash('success', result.how === 'form' ? 'WhatsApp form sent.' : 'The form link was sent on WhatsApp.')
        onDone(result.requests || [], made, result.problem ? `Sent as a link: ${result.problem}` : undefined)
        return
      }
      // Not sent (the 24-hour window is closed, or no number): the link is ready to share another way
      onDone(result.requests || [], made, result.windowClosed
        ? 'The customer has not messaged you in the last 24 hours, so WhatsApp did not deliver it. Send it from your own WhatsApp or copy the link.'
        : result.problem || 'It could not be sent on WhatsApp. Share the link instead.')
    } catch (err: any) {
      setError(err.message || 'The form could not be sent.')
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal title="Send a form" subtitle={deal.contact?.name ? `To ${deal.contact.name}` : deal.title || undefined} icon={<ClipboardList size={20} />} onClose={onClose}
      footer={forms?.length ? <>
        <button type="button" onClick={() => send('link')} disabled={!picked || !!busy} className={secondaryButton}>{busy === 'link' ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />}Just make the link</button>
        {phone && <button type="button" onClick={() => send('whatsapp')} disabled={!picked || !!busy} className={primaryButton}>{busy === 'whatsapp' ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}Send on WhatsApp</button>}
      </> : undefined}>
      <div className="space-y-3 pb-2">
        {!forms ? <div className="py-6 flex justify-center"><Loader2 className="animate-spin text-[#008069]" /></div>
          : !forms.length ? (
            <p className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800 px-3.5 py-3 text-[14.5px] text-[#4a5672] dark:text-slate-300">
              No forms yet. {canManage ? 'Make one in Sales Pipeline → Forms.' : 'Ask an admin or manager to make one in Sales Pipeline → Forms.'}
            </p>
          ) : (
            <div role="radiogroup" aria-label="Which form" className="grid gap-2">
              {forms.map((form) => (
                <button key={form.id} type="button" role="radio" aria-checked={picked === form.id} onClick={() => setPicked(form.id)}
                  className={`text-left rounded-2xl border px-3.5 py-3 cursor-pointer transition-colors ${picked === form.id ? 'border-[#008069] bg-[#e7f5f0] dark:bg-emerald-950/30' : 'border-[#e3e8f2] dark:border-slate-700 hover:border-[#8fcfbf]'}`}>
                  <span className="block text-[15px] font-bold text-[#0E1B3D] dark:text-white">{form.name}</span>
                  <span className="block text-[13px] text-[#6B7894]">{form.fields.length} question{form.fields.length === 1 ? '' : 's'}</span>
                </button>
              ))}
            </div>
          )}
        {forms && !!forms.length && !phone && <p className="text-[13.5px] text-[#6B7894]">This deal has no customer phone number: make the link and share it.</p>}
        {forms && !!forms.length && phone && <p className="text-[13px] text-[#6B7894]">Send on WhatsApp opens the form inside the chat when your WhatsApp is connected through Meta, else it sends the link. WhatsApp delivers only if the customer messaged you in the last 24 hours.</p>}
        {error && <p role="alert" className="rounded-xl bg-[#fdf0f0] dark:bg-red-950/30 px-3.5 py-3 text-[14px] text-[#b91c1c]">{error}</p>}
      </div>
    </Modal>
  )
}

// ── Share a form's link another way ─────────────────────────────────────────

function ShareForm({ orgId, deal, form, note, onClose, onShared }: { orgId: string; deal: Deal; form: SentForm; note?: string; onClose: () => void; onShared: () => void }) {
  const [copied, setCopied] = useState(false)
  const phone = String(deal.contact?.whatsapp || deal.contact?.phone || '').replace(/\D/g, '')
  const message = formMessage({ customer: deal.contact?.name, form: form.name, link: form.link })
  const noted = (how: 'copy' | 'whatsapp') => api(`/api/pipeline/leads/${deal.id}/forms`, { method: 'POST', body: JSON.stringify({ organizationId: orgId, action: 'shared', requestId: form.id, how, name: form.name }) }).then(onShared, () => {})

  const copy = async () => {
    try { await navigator.clipboard.writeText(form.link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { window.prompt('Copy this link', form.link) }
    noted('copy')
  }

  return (
    <Modal title={form.name} subtitle="Share the form" icon={<Link2 size={20} />} onClose={onClose}>
      <div className="space-y-4 pb-2">
        {note && <p className="rounded-xl bg-[#fdf0f0] dark:bg-red-950/30 px-3.5 py-3 text-[14px] text-[#b91c1c]">{note}</p>}
        <div>
          <p className="text-[14px] font-semibold text-[#0E1B3D] dark:text-white mb-1.5">Link to the form</p>
          <div className="flex gap-2">
            <input readOnly value={form.link} onFocus={(e) => e.currentTarget.select()} aria-label="Link to the form" className={`${input} min-w-0 flex-1 text-[14px]`} />
            <button type="button" onClick={copy} className={`${secondaryButton} shrink-0 px-3`} aria-label="Copy the link">{copied ? <Check size={16} /> : <Copy size={16} />}<span className="max-[379px]:hidden">{copied ? 'Copied' : 'Copy'}</span></button>
          </div>
        </div>
        {phone && (
          <a href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" onClick={() => noted('whatsapp')} className={`${primaryButton} w-full`}>
            <MessageCircle size={16} /> Send from my WhatsApp
          </a>
        )}
        <p className="text-[13px] text-[#6B7894]">The deal shows when the customer opens and fills it.</p>
      </div>
    </Modal>
  )
}
