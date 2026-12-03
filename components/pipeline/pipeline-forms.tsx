'use client'

/**
 * Sales Pipeline → Forms (owner, 2 Dec 2026): the forms a business builds once and sends from any deal. Each form works
 * as a web link and, when WhatsApp is connected through Meta, as a WhatsApp form that opens inside the chat.
 */

import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ClipboardList, Eye, Loader2, MessageCircle, Pencil, Plus, Trash2, X } from 'lucide-react'
import { FIELD_TYPE_LABEL, FIELD_TYPES, FORM_STARTERS, MAX_FIELDS, MAX_FILES_PER_QUESTION, MAX_OPTION_LENGTH, type FieldType } from '@/lib/pipeline/forms-rules'
import { api, card, Field, input, Modal, primaryButton, secondaryButton, Toggle, useWorkspace } from '../salon/ui'
import { PublicForm } from '../forms/public-form'
import { EmptyState, pickedChip, plainChip, selectInput, shortDate } from './shared'

type Flash = (tone: 'success' | 'error', text: string) => void

export interface FormFieldRow { id?: string; label: string; type: FieldType; required: boolean; options?: string[]; hint?: string }
export interface PipelineForm {
  id: string
  name: string
  intro: string
  thanks: string
  fields: FormFieldRow[]
  stageOnFill: string | null
  active: boolean
  whatsapp: { state: 'ready' | 'needs_publish' | 'failed' | 'off'; error: string | null }
  sent: number
  filled: number
  updated_at: string | null
}

const WA_WORDS: Record<PipelineForm['whatsapp']['state'], string> = {
  ready: 'WhatsApp form ready',
  needs_publish: 'WhatsApp form made on first send',
  failed: 'WhatsApp form not accepted',
  off: 'Goes as a link (it asks for a photo or file)',
}

export function PipelineForms({ orgId, flash }: { orgId: string; flash: Flash }) {
  const [forms, setForms] = useState<PipelineForm[] | null>(null)
  const [stages, setStages] = useState<{ id: string; name: string }[]>([])
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<PipelineForm | 'new' | null>(null)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await api(`/api/pipeline/forms?organizationId=${orgId}&all=1`)
      setForms(result.forms || []); setStages(result.stages || []); setError('')
    } catch (err: any) {
      setError(err.message || 'The forms could not be loaded.')
    }
  }, [orgId])
  useEffect(() => { load() }, [load])

  const publish = async (form: PipelineForm) => {
    setBusy(`wa:${form.id}`)
    try {
      await api('/api/pipeline/forms', { method: 'POST', body: JSON.stringify({ organizationId: orgId, action: 'whatsapp', id: form.id }) })
      flash('success', `"${form.name}" is ready as a WhatsApp form.`)
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy(''); load()
    }
  }

  const remove = async (form: PipelineForm) => {
    if (!window.confirm(form.sent ? `Switch off "${form.name}"? Forms already sent keep their answers.` : `Remove "${form.name}"?`)) return
    setBusy(`rm:${form.id}`)
    try {
      const result = await api(`/api/pipeline/forms?organizationId=${orgId}&id=${form.id}`, { method: 'DELETE' })
      flash('success', result.archived ? 'Form switched off. Its answers stay on the deals.' : 'Form removed.')
      load()
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy('')
    }
  }

  if (error && !forms) return <div className={`${card} p-5 text-[15px] text-[#b91c1c]`}>{error}</div>
  if (!forms) return <div className={`${card} p-8 flex justify-center`}><Loader2 className="animate-spin text-[#008069]" /></div>

  return (
    <div className="space-y-4">
      <div className={`${card} p-4 @xl:p-5 flex flex-col @xl:flex-row @xl:items-center gap-3`}>
        <div className="min-w-0 flex-1">
          <h2 className="text-[18px] font-extrabold text-[#0E1B3D] dark:text-white">Forms for your deals</h2>
          <p className="text-[14px] text-[#4a5672] dark:text-slate-400">Build a form once, then send it from any deal: as a link, or as a WhatsApp form that opens inside the chat. The deal shows when it is opened and filled, with the answers.</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={`${primaryButton} shrink-0`}><Plus size={18} /> New form</button>
      </div>

      {!forms.length ? (
        <EmptyState icon={<ClipboardList size={26} />} title="No forms yet" text="Start with a ready-made form (your requirement, book a visit, order details) and change the questions to suit you."
          action={<button type="button" onClick={() => setEditing('new')} className={primaryButton}><Plus size={18} /> New form</button>} />
      ) : (
        <div className="grid gap-3 @3xl:grid-cols-2">
          {forms.map((form) => {
            const rate = form.sent ? Math.round((form.filled / form.sent) * 100) : null
            const stage = stages.find((s) => s.id === form.stageOnFill)
            return (
              <div key={form.id} className={`${card} p-4 flex flex-col gap-3 ${form.active ? '' : 'opacity-70'}`}>
                <div className="flex items-start gap-3 min-w-0">
                  <span className="h-10 w-10 shrink-0 rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] flex items-center justify-center"><ClipboardList size={19} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-bold text-[#0E1B3D] dark:text-white break-words">{form.name}{!form.active && <span className="ml-2 align-middle text-[12px] font-semibold text-[#6B7894]">Switched off</span>}</p>
                    <p className="text-[13.5px] text-[#6B7894]">{form.fields.length} question{form.fields.length === 1 ? '' : 's'}{stage ? ` · filled → ${stage.name}` : ''}{form.updated_at ? ` · changed ${shortDate(form.updated_at)}` : ''}</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800 py-2"><p className="text-[17px] font-extrabold text-[#0E1B3D] dark:text-white">{form.sent}</p><p className="text-[12px] text-[#6B7894]">sent</p></div>
                  <div className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800 py-2"><p className="text-[17px] font-extrabold text-[#0E1B3D] dark:text-white">{form.filled}</p><p className="text-[12px] text-[#6B7894]">filled</p></div>
                  <div className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800 py-2"><p className="text-[17px] font-extrabold text-[#0E1B3D] dark:text-white">{rate === null ? '–' : `${rate}%`}</p><p className="text-[12px] text-[#6B7894]">filled rate</p></div>
                </div>
                <p className={`flex items-start gap-1.5 text-[13.5px] ${form.whatsapp.state === 'failed' ? 'text-[#b91c1c]' : 'text-[#4a5672] dark:text-slate-300'}`}>
                  <MessageCircle size={15} className="shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">{form.whatsapp.state === 'failed' && form.whatsapp.error ? form.whatsapp.error : WA_WORDS[form.whatsapp.state]}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setEditing(form)} className={`${secondaryButton} h-10 px-3`}><Pencil size={15} /> Change</button>
                  {form.active && form.whatsapp.state !== 'ready' && form.whatsapp.state !== 'off' && (
                    <button type="button" onClick={() => publish(form)} disabled={!!busy} className={`${secondaryButton} h-10 px-3`}>{busy === `wa:${form.id}` ? <Loader2 size={15} className="animate-spin" /> : <MessageCircle size={15} />}{form.whatsapp.state === 'failed' ? 'Try WhatsApp again' : 'Make WhatsApp form now'}</button>
                  )}
                  {form.active && (
                    <button type="button" onClick={() => remove(form)} disabled={!!busy} className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl text-[14px] font-semibold text-[#b91c1c] hover:bg-[#fdf0f0] dark:hover:bg-red-950/30 cursor-pointer">{busy === `rm:${form.id}` ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}{form.sent ? 'Switch off' : 'Remove'}</button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {editing && <FormEditor orgId={orgId} form={editing === 'new' ? null : editing} stages={stages} flash={flash} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

// ── Build or change a form ──────────────────────────────────────────────────

interface EditField { key: number; id?: string; label: string; type: FieldType; required: boolean; options: string; hint: string }

let nextKey = 1
const toEdit = (field: FormFieldRow): EditField => ({ key: nextKey++, id: field.id, label: field.label, type: field.type, required: field.required, options: (field.options || []).join('\n'), hint: field.hint || '' })
const isChoice = (type: FieldType) => type === 'choice' || type === 'multi'

function FormEditor({ orgId, form, stages, flash, onClose, onSaved }: {
  orgId: string; form: PipelineForm | null; stages: { id: string; name: string }[]; flash: Flash; onClose: () => void; onSaved: () => void
}) {
  const [picking, setPicking] = useState(!form)
  const [view, setView] = useState<'edit' | 'preview'>('edit')
  const { workspace } = useWorkspace()
  const [name, setName] = useState(form?.name || '')
  const [intro, setIntro] = useState(form?.intro || '')
  const [thanks, setThanks] = useState(form?.thanks || '')
  const [stageOnFill, setStageOnFill] = useState(form?.stageOnFill || '')
  const [active, setActive] = useState(form?.active !== false)
  const [fields, setFields] = useState<EditField[]>(() => (form?.fields || []).map(toEdit))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; field?: string } | null>(null)

  const start = (key: string | null) => {
    const starter = FORM_STARTERS.find((s) => s.key === key)
    if (starter) {
      setName(starter.name); setIntro(starter.intro); setThanks(starter.thanks)
      setFields(starter.fields.map((f) => toEdit(f)))
    } else {
      setFields([toEdit({ label: '', type: 'text', required: true })])
    }
    setPicking(false)
  }

  const change = (key: number, patch: Partial<EditField>) => setFields((list) => list.map((f) => (f.key === key ? { ...f, ...patch } : f)))
  const move = (index: number, by: number) => setFields((list) => {
    const next = [...list]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    return next
  })

  const save = async () => {
    setBusy(true); setError(null)
    const body = {
      organizationId: orgId, ...(form ? { id: form.id } : {}), name, intro, thanks, stageOnFill: stageOnFill || null, active,
      fields: fields.map((f) => ({ id: f.id, label: f.label, type: f.type, required: f.required, hint: f.hint, ...(isChoice(f.type) ? { options: f.options.split('\n').map((o) => o.trim()).filter(Boolean) } : {}) })),
    }
    try {
      await api('/api/pipeline/forms', { method: form ? 'PUT' : 'POST', body: JSON.stringify(body) })
      flash('success', form ? 'Form saved.' : 'Form made. Send it from any deal.')
      onSaved()
    } catch (err: any) {
      const match = /^Question (\d+)/.exec(err.message || '')
      setError({ text: err.message || 'The form could not be saved.', field: match ? `q${Number(match[1]) - 1}` : undefined })
      setView('edit')
    } finally {
      setBusy(false)
    }
  }

  if (picking) {
    return (
      <Modal title="New form" subtitle="Start from one of these, or from a blank form" icon={<ClipboardList size={20} />} onClose={onClose}>
        <div className="grid gap-2 pb-3">
          {FORM_STARTERS.map((starter) => (
            <button key={starter.key} type="button" onClick={() => start(starter.key)} className="text-left rounded-2xl border border-[#e3e8f2] dark:border-slate-700 p-3.5 hover:border-[#8fcfbf] cursor-pointer">
              <span className="block text-[15.5px] font-bold text-[#0E1B3D] dark:text-white">{starter.name}</span>
              <span className="block text-[13.5px] text-[#6B7894]">{starter.fields.map((f) => f.label).join(' · ')}</span>
            </button>
          ))}
          <button type="button" onClick={() => start(null)} className="text-left rounded-2xl border border-dashed border-[#d5ddeb] dark:border-slate-700 p-3.5 hover:border-[#8fcfbf] cursor-pointer">
            <span className="block text-[15.5px] font-bold text-[#0E1B3D] dark:text-white">Blank form</span>
            <span className="block text-[13.5px] text-[#6B7894]">Write your own questions</span>
          </button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title={form ? 'Change form' : 'New form'} subtitle={form?.sent ? 'Forms already sent keep the questions they were sent with' : 'Works as a link and as a WhatsApp form'} icon={<ClipboardList size={20} />} onClose={onClose} size="lg"
      footer={<>
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        <button type="button" onClick={save} disabled={busy} className={primaryButton}>{busy && <Loader2 size={16} className="animate-spin" />}Save form</button>
      </>}>
      <div role="tablist" aria-label="Edit or preview" className="grid grid-cols-2 gap-1 rounded-xl bg-[#f4f6fa] dark:bg-slate-800 p-1 mb-4">
        {([['edit', 'Edit', Pencil], ['preview', 'Preview', Eye]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
            className={`h-9 rounded-lg inline-flex items-center justify-center gap-1.5 text-[14px] font-semibold cursor-pointer transition-colors ${view === id ? 'bg-white dark:bg-[#111b21] text-[#0E1B3D] dark:text-white shadow-sm' : 'text-[#6B7894] hover:text-[#0E1B3D] dark:hover:text-white'}`}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {view === 'preview' ? (
        <div className="pb-2 space-y-2">
          <p className="text-[13px] text-[#6B7894]">What the customer sees from the link. On WhatsApp the same questions open inside the chat. Nothing is sent from here.</p>
          <div className="rounded-2xl bg-[#f4f6fa] p-2 sm:p-3">
            <PublicForm
              key={JSON.stringify(fields)}
              preview
              token="preview"
              status="sent"
              name={name.trim() || 'Your form'}
              intro={intro.trim()}
              thanks={thanks.trim()}
              fields={fields.filter((f) => f.label.trim()).map((f) => ({
                id: f.id || `p${f.key}`, label: f.label.trim(), type: f.type, required: f.required,
                ...(isChoice(f.type) ? { options: f.options.split('\n').map((o) => o.trim()).filter(Boolean) } : {}),
              }))}
              business={{ name: workspace?.orgName || 'Your business', logo: null, phone: null }}
            />
          </div>
        </div>
      ) : (
      <div className="space-y-4 pb-2">
        <Field label="Form name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Site visit details" className={input} /></Field>
        <Field label="A few words on top (optional)" hint="Shown above the questions."><textarea value={intro} onChange={(e) => setIntro(e.target.value)} maxLength={500} rows={2} className={`${input} h-auto py-2.5 resize-y`} /></Field>

        <div className="space-y-2.5">
          <p className="flex items-baseline justify-between gap-3 text-[14px] font-semibold text-[#0E1B3D] dark:text-white">Questions <span className="text-[12.5px] font-normal text-[#6B7894]">{fields.length} of {MAX_FIELDS}</span></p>
          {fields.map((field, index) => (
            <div key={field.key} className={`rounded-2xl border p-3 space-y-2.5 ${error?.field === `q${index}` ? 'border-[#f3c7c7] bg-[#fdf0f0]/40' : 'border-[#e3e8f2] dark:border-slate-700'}`}>
              <div className="flex items-start gap-2">
                <span className="mt-2.5 text-[13px] font-bold text-[#8a94a8] w-5 shrink-0 text-right">{index + 1}</span>
                <input value={field.label} onChange={(e) => change(field.key, { label: e.target.value })} maxLength={80} placeholder="Write the question" aria-label={`Question ${index + 1}`} className={`${input} min-w-0 flex-1`} />
                <div className="flex shrink-0">
                  <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move up" className="h-11 w-9 flex items-center justify-center rounded-lg text-[#6B7894] hover:bg-[#f4f6fa] dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"><ArrowUp size={16} /></button>
                  <button type="button" onClick={() => move(index, 1)} disabled={index === fields.length - 1} aria-label="Move down" className="h-11 w-9 flex items-center justify-center rounded-lg text-[#6B7894] hover:bg-[#f4f6fa] dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"><ArrowDown size={16} /></button>
                  <button type="button" onClick={() => setFields((list) => list.filter((f) => f.key !== field.key))} aria-label="Remove question" className="h-11 w-9 flex items-center justify-center rounded-lg text-[#b91c1c] hover:bg-[#fdf0f0] dark:hover:bg-red-950/30 cursor-pointer"><X size={17} /></button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-7">
                <select value={field.type} onChange={(e) => change(field.key, { type: e.target.value as FieldType })} aria-label="Kind of answer" className={`${selectInput} w-auto min-w-[150px]`}>
                  {FIELD_TYPES.map((type) => <option key={type} value={type}>{FIELD_TYPE_LABEL[type]}</option>)}
                </select>
                <button type="button" onClick={() => change(field.key, { required: !field.required })} aria-pressed={field.required}
                  className={`h-10 px-3 rounded-xl border text-[13.5px] font-semibold cursor-pointer ${field.required ? pickedChip : plainChip}`}>{field.required ? 'Must answer' : 'Optional'}</button>
              </div>
              {field.type === 'file' && (
                <p className="pl-7 text-[12.5px] text-[#6B7894]">Customers add up to {MAX_FILES_PER_QUESTION} photos or PDF, Word or Excel files, 10 MB each. Kept private: your team opens them from the deal. A form with this question goes as a link, not as a WhatsApp form.</p>
              )}
              {isChoice(field.type) && (
                <div className="pl-7">
                  <textarea value={field.options} onChange={(e) => change(field.key, { options: e.target.value })} rows={3} placeholder={'One choice per line\ne.g. Morning\nAfternoon\nEvening'} aria-label="Choices" className={`${input} h-auto py-2.5 resize-y text-[14.5px]`} />
                  {(() => {
                    const lines = field.options.split('\n').map((o) => o.trim()).filter(Boolean)
                    const long = lines.find((o) => o.length > MAX_OPTION_LENGTH)
                    return long
                      ? <p className="mt-1 text-[12.5px] text-[#b91c1c]">&quot;{long.slice(0, 40)}&quot; is {long.length} letters. WhatsApp shows up to {MAX_OPTION_LENGTH}: make it shorter.</p>
                      : <p className="mt-1 text-[12.5px] text-[#6B7894]">{lines.length} choice{lines.length === 1 ? '' : 's'}. One per line, 2 to 20, up to {MAX_OPTION_LENGTH} letters each.</p>
                  })()}
                </div>
              )}
            </div>
          ))}
          {fields.length < MAX_FIELDS && (
            <button type="button" onClick={() => setFields((list) => [...list, toEdit({ label: '', type: 'text', required: false })])} className={`${secondaryButton} w-full`}><Plus size={17} /> Add a question</button>
          )}
        </div>

        <Field label="Thank-you words (optional)" hint="Shown after the customer sends the form."><textarea value={thanks} onChange={(e) => setThanks(e.target.value)} maxLength={300} rows={2} placeholder="Thank you! We will call you soon." className={`${input} h-auto py-2.5 resize-y`} /></Field>
        <Field label="When it is filled, move the deal to" hint="Optional. Only open deals move.">
          <select value={stageOnFill} onChange={(e) => setStageOnFill(e.target.value)} className={selectInput}>
            <option value="">Leave the deal where it is</option>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        {form && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#e3e8f2] dark:border-slate-700 px-3.5 py-3">
            <span className="min-w-0"><span className="block text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white">Can be sent from deals</span><span className="block text-[13px] text-[#6B7894]">Off: it stays here with its answers, but deals cannot send it.</span></span>
            <Toggle checked={active} onChange={setActive} label="Can be sent from deals" />
          </div>
        )}
        {error && <p role="alert" className="rounded-xl bg-[#fdf0f0] dark:bg-red-950/30 px-3.5 py-3 text-[14px] text-[#b91c1c]">{error.text}</p>}
      </div>
      )}
    </Modal>
  )
}

