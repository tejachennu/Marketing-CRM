'use client'

/**
 * Send an approved WhatsApp template to a deal's customer, from the deal (owner, 29 Nov 2026: Sales Pipeline "missing
 * features"). A template works even when the 24-hour chat window is closed. The send is noted in the deal's history.
 */

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Search, Send } from 'lucide-react'
import { api, Field, input, Modal, primaryButton, secondaryButton } from '../salon/ui'
import type { Deal } from './shared'

interface Template {
  sid: string
  name: string
  raw_name?: string
  whatsapp_template_name?: string
  language?: string
  body?: string
  category?: string
  approval_status?: string
  variables?: string[]
  sampleValues?: Record<string, string>
  components?: unknown
}

const firstName = (name: string | null | undefined) => String(name || '').trim().split(/\s+/)[0] || ''

/** Blanks filled with what the deal already knows: the customer's name, the deal, its value. */
export function suggestedValue(key: string, sample: string | undefined, deal: Pick<Deal, 'title' | 'contact'>): string {
  const k = key.toLowerCase()
  if (/name|customer|client/.test(k)) return firstName(deal.contact?.name) || sample || ''
  if (/deal|product|service|item/.test(k)) return deal.title || sample || ''
  if (key === '1' && deal.contact?.name) return firstName(deal.contact.name)
  return sample || ''
}

export function SendTemplate({ orgId, deal, conversationId, onClose, onSent, flash }: {
  orgId: string
  deal: Deal
  conversationId: string | null
  onClose: () => void
  onSent: (templateName: string) => void
  flash: (tone: 'success' | 'error', text: string) => void
}) {
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Template | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)
  const phone = String(deal.contact?.whatsapp || deal.contact?.phone || '')

  useEffect(() => {
    api(`/api/templates?organizationId=${orgId}`)
      .then((data) => setTemplates(((data.templates || []) as Template[]).filter((t) => String(t.approval_status || 'APPROVED').toUpperCase() === 'APPROVED')))
      .catch((err) => setError(err.message))
  }, [orgId])

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (templates || []).filter((t) => !term || `${t.name} ${t.body || ''}`.toLowerCase().includes(term))
  }, [templates, q])

  const pick = (t: Template) => {
    setPicked(t)
    const next: Record<string, string> = {}
    for (const v of t.variables || []) next[v] = suggestedValue(v, t.sampleValues?.[v], deal)
    setValues(next)
  }

  const preview = useMemo(() => {
    let text = picked?.body || ''
    for (const [k, v] of Object.entries(values)) text = text.split(`{{${k}}}`).join(v || `{{${k}}}`)
    return text
  }, [picked, values])

  const send = async () => {
    if (!picked) return
    const empty = (picked.variables || []).filter((v) => !String(values[v] || '').trim())
    if (empty.length) { flash('error', `Fill in ${empty.map((v) => `{{${v}}}`).join(', ')} first.`); return }
    setSending(true)
    try {
      const name = picked.whatsapp_template_name || picked.raw_name || picked.name
      const res = await fetch('/api/messages/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: orgId, conversationId: conversationId || undefined, contactId: deal.contact_id, phoneNumber: phone,
          templateSid: picked.sid, templateName: name, templateLanguage: picked.language || 'en', templateVariables: values,
          templateMetaComponents: picked.components || null, message: preview, channel: 'whatsapp',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.success === false || data.twilioSent === false) throw new Error(data.error || 'WhatsApp did not take the message. Check the template and try again.')
      onSent(picked.name)
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setSending(false)
    }
  }

  const footer = picked ? (
    <>
      <button type="button" onClick={() => setPicked(null)} className={secondaryButton}>Back</button>
      <button type="button" onClick={send} disabled={sending || !phone} className={primaryButton}>{sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Send on WhatsApp</button>
    </>
  ) : <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>

  return (
    <Modal title={picked ? picked.name : 'Send a WhatsApp template'} subtitle={`To ${deal.contact?.name || 'the customer'}${phone ? ` · +${phone.replace(/\D/g, '')}` : ''}`} onClose={onClose} footer={footer}>
      {!phone && <p className="mb-3 rounded-xl bg-[#fdf0f0] text-[#b91c1c] px-3.5 py-2.5 text-[14px] font-semibold">This customer has no WhatsApp number. Add one in Contacts first.</p>}
      {error && <p className="text-[14.5px] text-[#b91c1c] py-4">{error}</p>}
      {!templates && !error && <div className="py-12 flex justify-center"><Loader2 className="animate-spin text-[#008069]" size={26} /></div>}
      {templates && !picked && (
        <div className="space-y-3 pb-2">
          <p className="text-[14px] text-[#4a5672] dark:text-slate-400">Approved templates reach the customer even when they have not written in the last 24 hours.</p>
          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8a94a8]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a template" aria-label="Find a template" className={`${input} pl-10`} />
          </div>
          {shown.length === 0 && <p className="py-6 text-center text-[14px] text-[#6B7894]">{templates.length ? 'No template matches.' : 'No approved templates yet. Make one in WhatsApp templates and send it to Meta.'}</p>}
          <ul className="space-y-2">
            {shown.map((t) => (
              <li key={t.sid}>
                <button type="button" onClick={() => pick(t)} className="w-full text-left rounded-xl border border-[#e3e8f2] dark:border-slate-700 px-3.5 py-3 hover:border-[#8fcfbf] cursor-pointer">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-bold text-[#0E1B3D] dark:text-white truncate">{t.name}</span>
                    {t.category && <span className="shrink-0 text-[11.5px] font-semibold text-[#6B7894] uppercase tracking-wide">{t.category}</span>}
                  </span>
                  {t.body && <span className="mt-0.5 block text-[13.5px] text-[#4a5672] dark:text-slate-400 line-clamp-2">{t.body}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {picked && (
        <div className="space-y-3 pb-2">
          {(picked.variables || []).map((v) => (
            <Field key={v} label={`{{${v}}}`}>
              <input value={values[v] || ''} onChange={(e) => setValues({ ...values, [v]: e.target.value })} maxLength={200} className={input} />
            </Field>
          ))}
          <div>
            <span className="block text-[14px] font-semibold text-[#0E1B3D] dark:text-white mb-1.5">What the customer gets</span>
            <div className="rounded-2xl bg-[#e7f5f0] dark:bg-emerald-950/30 px-4 py-3 text-[14.5px] text-[#0E1B3D] dark:text-slate-100 whitespace-pre-line [overflow-wrap:anywhere]">{preview || 'This template has no text.'}</div>
          </div>
        </div>
      )}
    </Modal>
  )
}
