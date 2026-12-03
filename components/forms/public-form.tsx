'use client'

/**
 * The page a customer fills (/form/<token>): a form sent from a deal in the Sales Pipeline. Plain and large enough for a
 * phone; the business hears the moment it is filled (the deal's history and a pop-up on the owner's phone).
 */

import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, FileText, Loader2, MessageCircle, Paperclip, Phone, X, XCircle } from 'lucide-react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { FILE_ACCEPT, fileProblem, MAX_FILES_PER_QUESTION, type FormField, type RequestStatus } from '@/lib/pipeline/forms-rules'

// Its own storage client with no saved sign-in (the dashboard's is not needed to upload to a one-time address)
let storage: SupabaseClient | null = null
const storageClient = () => (storage ||= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || '', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '', { auth: { persistSession: false, autoRefreshToken: false } }))

const box = 'w-full rounded-xl border border-[#d5ddeb] bg-white px-3.5 text-[16px] text-[#0E1B3D] placeholder:text-[#8a94a8] focus:outline-none focus:border-[#008069] focus:ring-2 focus:ring-[#008069]/15'
const primary = 'inline-flex w-full items-center justify-center gap-2 h-12 px-5 rounded-xl bg-[#008069] hover:bg-[#006d5b] text-white text-[16px] font-bold cursor-pointer transition-colors disabled:opacity-60'
const contactButton = 'inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-[#d5ddeb] bg-white text-[15px] font-semibold text-[#0E1B3D] hover:bg-[#f4f6fa]'

type Value = string | string[]

export function PublicForm({ token, status, name, intro, thanks, fields, business, preview = false }: {
  token: string
  status: RequestStatus
  name: string
  intro: string
  thanks: string
  fields: FormField[]
  business: { name: string; logo: string | null; phone: string | null }
  /** The form builder's preview: nothing is sent anywhere, Send shows the thank-you */
  preview?: boolean
}) {
  const [state, setState] = useState<RequestStatus>(status)
  const [values, setValues] = useState<Record<string, Value>>({})
  const [busy, setBusy] = useState(false)
  // Files still uploading: Send waits for them
  const [uploading, setUploading] = useState(0)
  const [error, setError] = useState<{ text: string; field?: string } | null>(null)

  // Opened in a browser: the deal says "The customer opened the form" (link previews never run this)
  useEffect(() => {
    if (status !== 'sent' || preview) return
    fetch(`/api/public/form/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seen: true }) }).catch(() => {})
  }, [status, token, preview])

  const digits = String(business.phone || '').replace(/\D/g, '')
  const answered = (id: string) => (Array.isArray(values[id]) ? (values[id] as string[]).length > 0 : Boolean(String(values[id] || '').trim()))
  const missing = fields.filter((f) => f.required && !answered(f.id))
  const done = fields.filter((f) => answered(f.id)).length

  // Files finish uploading one by one: each change is made on the latest list (two finishing together both count)
  const changeFiles = (id: string, change: (paths: string[]) => string[]) => {
    setValues((v) => ({ ...v, [id]: change(Array.isArray(v[id]) ? (v[id] as string[]) : []) }))
    if (error?.field === id) setError(null)
  }
  const set = (id: string, value: Value) => { setValues((v) => ({ ...v, [id]: value })); if (error?.field === id) setError(null) }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (uploading) {
      setError({ text: 'Please wait: your files are still uploading.' })
      return
    }
    if (missing.length) {
      setError({ text: `Please answer "${missing[0].label}".`, field: missing[0].id })
      document.getElementById(`q-${missing[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    if (preview) { setState('filled'); return }
    setBusy(true); setError(null)
    try {
      const response = await fetch(`/api/public/form/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers: values }) })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 409 && /already filled/i.test(data.error || '')) { setState('filled'); return }
        if (response.status === 409 && /cancelled/i.test(data.error || '')) { setState('cancelled'); return }
        setError({ text: data.error || 'Your answers could not be sent. Please try again.', field: data.field })
        if (data.field) document.getElementById(`q-${data.field}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        return
      }
      setState('filled')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch {
      setError({ text: 'No internet? Your answers were not sent. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  const header = (
    <div className="flex items-center gap-3 min-w-0">
      {business.logo
        ? <img src={business.logo} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover border border-[#e3e8f2] bg-white" />
        : <span className="h-12 w-12 shrink-0 rounded-xl bg-[#e7f5f0] text-[#008069] flex items-center justify-center text-[18px] font-extrabold">{business.name.slice(0, 1).toUpperCase()}</span>}
      <div className="min-w-0">
        <p className="text-[13.5px] font-semibold text-[#6B7894] truncate">{business.name}</p>
        <h1 className="text-[21px] sm:text-[24px] font-extrabold leading-tight break-words">{name}</h1>
      </div>
    </div>
  )

  const contact = (digits.length >= 10) && (
    <div className="grid grid-cols-2 gap-2">
      <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" className={contactButton}><MessageCircle size={17} /> WhatsApp</a>
      <a href={`tel:+${digits}`} className={contactButton}><Phone size={17} /> Call</a>
    </div>
  )

  if (state === 'filled' || state === 'cancelled') {
    const done = state === 'filled'
    return (
      <div className="rounded-2xl bg-white text-[#0E1B3D] [color-scheme:light] border border-[#e3e8f2] p-5 sm:p-7 space-y-5">
        {header}
        <div className={`rounded-xl px-4 py-5 text-center ${done ? 'bg-[#e7f5f0]' : 'bg-[#f4f6fa]'}`}>
          {done ? <CheckCircle2 size={40} className="mx-auto text-[#008069]" /> : <XCircle size={40} className="mx-auto text-[#6B7894]" />}
          <p className="mt-2 text-[18px] font-bold">{done ? 'Thank you!' : 'This form is closed'}</p>
          <p className="mt-1 text-[15px] text-[#4a5672] whitespace-pre-line">{done ? thanks || `${business.name} has your answers and will get back to you.` : `${business.name} has cancelled this form. Please contact them if you have questions.`}</p>
        </div>
        {contact}
      </div>
    )
  }

  return (
    <form onSubmit={submit} noValidate className="rounded-2xl bg-white text-[#0E1B3D] [color-scheme:light] border border-[#e3e8f2] p-5 sm:p-7 space-y-5">
      {header}
      {intro && <p className="text-[15.5px] text-[#4a5672] whitespace-pre-line">{intro}</p>}
      {/* How far along: answered questions out of all, and the ones that must be answered */}
      {fields.length > 1 && (
        <div aria-live="polite">
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="font-semibold text-[#4a5672]">{done} of {fields.length} answered</span>
            {missing.length > 0 && <span className="text-[#6B7894]">{missing.length} still needed</span>}
          </div>
          <div className="mt-1.5 h-1.5 rounded-full bg-[#eef1f6] overflow-hidden"><div className="h-full rounded-full bg-[#008069] transition-[width] duration-300" style={{ width: `${Math.round((done / fields.length) * 100)}%` }} /></div>
        </div>
      )}
      {fields.map((field) => {
        const bad = error?.field === field.id
        const label = (
          <span className="block text-[15.5px] font-semibold mb-1.5">
            {field.label}{field.required ? <span className="text-[#b91c1c]" aria-hidden> *</span> : <span className="ml-1 text-[13px] font-normal text-[#8a94a8]">(optional)</span>}
          </span>
        )
        const hint = field.hint && <span className="block -mt-0.5 mb-1.5 text-[13.5px] text-[#6B7894]">{field.hint}</span>
        const ring = bad ? 'border-[#b91c1c] focus:border-[#b91c1c] focus:ring-[#b91c1c]/15' : ''
        if (field.type === 'file') {
          return (
            <div key={field.id} id={`q-${field.id}`} role="group" aria-label={field.label} className="min-w-0">
              {label}
              {hint}
              <FileQuestion token={token} fieldId={field.id} preview={preview} bad={bad}
                onFiles={(change) => changeFiles(field.id, change)} onBusy={(delta) => setUploading((n) => Math.max(0, n + delta))} />
            </div>
          )
        }
        if (field.type === 'choice' || field.type === 'multi') {
          const picked = values[field.id]
          return (
            <fieldset key={field.id} id={`q-${field.id}`} className="min-w-0">
              <legend className="contents">{label}</legend>
              {hint}
              <div className="grid gap-2">
                {(field.options || []).map((option) => {
                  const on = field.type === 'multi' ? Array.isArray(picked) && picked.includes(option) : picked === option
                  return (
                    <label key={option} className={`flex items-center gap-3 min-h-12 px-3.5 py-2.5 rounded-xl border cursor-pointer transition-colors ${on ? 'border-[#008069] bg-[#e7f5f0]' : bad ? 'border-[#f3c7c7]' : 'border-[#d5ddeb] hover:border-[#8fcfbf]'}`}>
                      <input
                        type={field.type === 'multi' ? 'checkbox' : 'radio'}
                        name={field.id}
                        checked={on}
                        onChange={() => {
                          if (field.type === 'multi') {
                            const list = Array.isArray(picked) ? picked : []
                            set(field.id, on ? list.filter((o) => o !== option) : [...list, option])
                          } else set(field.id, option)
                        }}
                        className="h-5 w-5 shrink-0 accent-[#008069]"
                      />
                      <span className="text-[15.5px] break-words min-w-0">{option}</span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          )
        }
        const common = { id: `q-${field.id}`, value: String(values[field.id] || ''), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(field.id, e.target.value), 'aria-invalid': bad || undefined }
        return (
          <label key={field.id} className="block min-w-0">
            {label}
            {hint}
            {field.type === 'long'
              ? <textarea {...common} rows={4} maxLength={2000} className={`${box} ${ring} py-3 min-h-[110px] resize-y`} />
              : <input {...common}
                  type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : field.type === 'date' ? 'date' : 'text'}
                  inputMode={field.type === 'number' ? 'decimal' : field.type === 'phone' ? 'tel' : undefined}
                  autoComplete={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : undefined}
                  maxLength={field.type === 'date' ? undefined : 500}
                  className={`${box} ${ring} h-12`} />}
          </label>
        )
      })}
      {error && <p role="alert" className="rounded-xl bg-[#fdf0f0] px-3.5 py-3 text-[14.5px] text-[#b91c1c]">{error.text}</p>}
      <button type="submit" disabled={busy} className={primary}>{(busy || uploading > 0) && <Loader2 size={18} className="animate-spin" />}{uploading ? 'Uploading files…' : 'Send my answers'}</button>
      {contact}
    </form>
  )
}

// ── A "Photo or file" question ──────────────────────────────────────────────

interface Attached { key: number; name: string; size: number; path: string | null; error: string | null }

const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)
let attachKey = 1

/**
 * Add up to 3 photos or files: each goes straight to the business's private storage through a one-time address from
 * the server, inside this form's own folder. The answer is the list of stored files.
 */
function FileQuestion({ token, fieldId, onFiles, onBusy, preview, bad }: {
  token: string; fieldId: string; onFiles: (change: (paths: string[]) => string[]) => void; onBusy: (delta: number) => void; preview: boolean; bad: boolean
}) {
  const [items, setItems] = useState<Attached[]>([])
  const picker = useRef<HTMLInputElement | null>(null)

  const upload = async (file: File, key: number) => {
    const problem = fileProblem(file.name, file.size)
    if (problem) { setItems((list) => list.map((i) => (i.key === key ? { ...i, error: problem } : i))); return }
    if (preview) {
      // The builder's preview: nothing is uploaded
      const path = `preview/${key}-${file.name}`
      setItems((list) => list.map((i) => (i.key === key ? { ...i, path } : i)))
      onFiles((paths) => [...paths, path])
      return
    }
    onBusy(1)
    try {
      const response = await fetch(`/api/public/form/${token}/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fieldId, fileName: file.name, size: file.size }) })
      const address = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(address.error || 'The file could not be uploaded.')
      const { error } = await storageClient().storage.from(address.bucket).uploadToSignedUrl(address.path, address.token, file, { contentType: file.type || undefined })
      if (error) throw new Error('The file could not be uploaded. Check your internet and try again.')
      setItems((list) => list.map((i) => (i.key === key ? { ...i, path: address.path } : i)))
      onFiles((paths) => [...paths, address.path])
    } catch (err: any) {
      setItems((list) => list.map((i) => (i.key === key ? { ...i, error: err.message || 'The file could not be uploaded.' } : i)))
    } finally {
      onBusy(-1)
    }
  }

  const pick = (files: FileList | null) => {
    const room = MAX_FILES_PER_QUESTION - items.filter((i) => !i.error).length
    const chosen = [...(files || [])].slice(0, Math.max(0, room))
    const added = chosen.map((file) => ({ key: attachKey++, name: file.name, size: file.size, path: null, error: null }))
    setItems((list) => [...list.filter((i) => !i.error), ...added])
    chosen.forEach((file, n) => upload(file, added[n].key))
    if (picker.current) picker.current.value = ''
  }

  const remove = (item: Attached) => {
    setItems((list) => list.filter((i) => i.key !== item.key))
    if (item.path) onFiles((paths) => paths.filter((p) => p !== item.path))
  }

  const full = items.filter((i) => !i.error).length >= MAX_FILES_PER_QUESTION
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div key={item.key} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${item.error ? 'border-[#f3c7c7] bg-[#fdf0f0]' : 'border-[#d5ddeb]'}`}>
          <span className="h-9 w-9 shrink-0 rounded-lg bg-[#f4f6fa] text-[#4a5672] flex items-center justify-center">
            {item.path || item.error ? <FileText size={18} /> : <Loader2 size={18} className="animate-spin text-[#008069]" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-semibold truncate">{item.name}</span>
            <span className={`block text-[12.5px] ${item.error ? 'text-[#b91c1c]' : 'text-[#6B7894]'}`}>{item.error || (item.path ? `${sizeText(item.size)} · added` : `${sizeText(item.size)} · uploading…`)}</span>
          </span>
          <button type="button" onClick={() => remove(item)} aria-label={`Remove ${item.name}`} className="h-9 w-9 shrink-0 rounded-lg flex items-center justify-center text-[#6B7894] hover:bg-[#f4f6fa] cursor-pointer"><X size={17} /></button>
        </div>
      ))}
      {!full && (
        <label className={`flex items-center justify-center gap-2 min-h-12 rounded-xl border-2 border-dashed px-4 py-3 text-[15px] font-semibold cursor-pointer transition-colors ${bad ? 'border-[#f3c7c7] text-[#b91c1c]' : 'border-[#d5ddeb] text-[#008069] hover:border-[#8fcfbf] hover:bg-[#f6fbf9]'}`}>
          <Paperclip size={18} /> {items.length ? 'Add another' : 'Add a photo or file'}
          <input ref={picker} type="file" accept={FILE_ACCEPT} multiple className="sr-only" onChange={(e) => pick(e.target.files)} />
        </label>
      )}
      <p className="text-[12.5px] text-[#6B7894]">Photos, PDF, Word or Excel · up to {MAX_FILES_PER_QUESTION}, 10 MB each</p>
    </div>
  )
}
