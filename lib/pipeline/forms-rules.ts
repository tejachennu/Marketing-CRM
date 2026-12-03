/**
 * Sales Pipeline forms (owner, 2 Dec 2026: "a sale having dynamic forms, 2 types, WhatsApp form or custom form link ...
 * create it in the settings ... share it ... filling status for that particular deal ... admin dashboard"): the rules,
 * with no database. Browser-safe: the form builder, the deal sheet, the public form page and the dashboard use them too.
 *
 * - A form is built once (name, a few lines of intro, up to 20 questions, a thank-you line). It works two ways: as a
 *   web link anyone can open (/form/<code>), and, when the business's WhatsApp is connected through Meta, as a WhatsApp
 *   form that opens inside the chat (a published Meta Flow made from the same questions).
 * - Sending a form from a deal makes a "request": its own link code, a copy of the questions as they were, and a status
 *   (sent → opened → filled, or cancelled). The deal shows it; a filled form can move the deal to a stage.
 */

import { istDate } from '../salon/spoken'
import type { MetaFlowScreen, MetaFormField } from '../flows/flow-types'

// ── Questions ───────────────────────────────────────────────────────────────

export const FIELD_TYPES = ['text', 'long', 'number', 'email', 'phone', 'date', 'choice', 'multi', 'file'] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: 'Short answer',
  long: 'Long answer',
  number: 'Number',
  email: 'Email',
  phone: 'Phone number',
  date: 'Date',
  choice: 'Pick one',
  multi: 'Pick any',
  file: 'Photo or file',
}

export const MAX_FIELDS = 20
export const MAX_OPTIONS = 20
/** WhatsApp shows at most 30 characters of a choice */
export const MAX_OPTION_LENGTH = 30
export const MAX_LABEL_LENGTH = 80
export const MAX_NAME_LENGTH = 60
export const MAX_INTRO_LENGTH = 500
export const MAX_THANKS_LENGTH = 300
export const MAX_ANSWER_LENGTH = 2000

// ── Files the customer attaches (a "Photo or file" question) ────────────────

/** Photos and the usual documents; nothing that runs (no .exe, .html, .svg). */
export const FILE_ENDINGS: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic',
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
export const FILE_ACCEPT = Object.keys(FILE_ENDINGS).map((e) => `.${e}`).join(',')
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_FILES_PER_QUESTION = 3

export const fileEndingOf = (name: unknown) => (/\.([a-z0-9]{2,5})$/i.exec(String(name || ''))?.[1] || '').toLowerCase()

/** Why a file cannot be attached, in plain words, or null when it can. */
export function fileProblem(name: unknown, size: unknown): string | null {
  if (!FILE_ENDINGS[fileEndingOf(name)]) return 'Please choose a photo (JPG, PNG) or a PDF, Word or Excel file.'
  const bytes = Number(size)
  if (!Number.isFinite(bytes) || bytes <= 0) return 'This file is empty.'
  if (bytes > MAX_FILE_BYTES) return 'This file is bigger than 10 MB. Please choose a smaller one.'
  return null
}

/** Where a request's files for one question are kept: its own folder, so an answer can only point at its own files. */
export const fileFolder = (organizationId: string, requestId: string, fieldId: string) => `forms/${organizationId}/${requestId}/${fieldId}/`

/** The name to show for a stored file ("1764…-ab12cd-site_photo.jpg" → "site_photo.jpg"). */
export function fileNameOf(path: unknown): string {
  const last = String(path || '').split('/').pop() || 'file'
  return last.replace(/^\d+-[a-z0-9]+-/, '') || last
}

/** A safe stored name for an uploaded file, keeping a readable part of its own name. */
export function storedFileName(name: string, now = Date.now(), random = Math.random().toString(36).slice(2, 8)): string {
  const ending = fileEndingOf(name)
  const base = name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'file'
  return `${now}-${random}-${base}.${ending}`
}

/** True when a form asks for a file: it then goes as a link (a WhatsApp form sends files back in a way this app does not read). */
export const asksForFile = (fields: { type: string }[]) => fields.some((f) => f.type === 'file')

export interface FormField {
  id: string
  label: string
  type: FieldType
  required: boolean
  options?: string[]
  hint?: string
}

export interface FormInput {
  name: string
  intro: string
  fields: FormField[]
  thanks: string
  stageOnFill: string | null
  active: boolean
}

/** What the questions look like when a request is made: the request keeps this copy, so editing the form later never
 *  changes what a customer was asked. */
export interface FormSnapshot {
  name: string
  intro: string
  thanks: string
  fields: FormField[]
}

export type Answers = Record<string, string | string[]>

const text = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const longText = (value: unknown, max: number) => String(value ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max)
const isUuid = (value: unknown) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value ?? ''))

/** Field ids are short and safe for WhatsApp ("f1", "f2"…): Meta wants letters, digits and _ only. */
export const isFieldId = (id: unknown) => /^f\d{1,3}$/.test(String(id ?? ''))

function nextFieldId(used: Set<string>): string {
  let n = 1
  while (used.has(`f${n}`)) n++
  return `f${n}`
}

/** A form from the builder, checked. Errors name the question (1-based) so the screen can point at it. */
export function cleanForm(body: any): { value: FormInput } | { error: string; field?: string } {
  const name = text(body?.name, MAX_NAME_LENGTH)
  if (!name) return { error: 'Give the form a name, e.g. "Site visit details".', field: 'name' }
  const rawFields = Array.isArray(body?.fields) ? body.fields : []
  if (!rawFields.length) return { error: 'Add at least one question.', field: 'fields' }
  if (rawFields.length > MAX_FIELDS) return { error: `A form can have up to ${MAX_FIELDS} questions.`, field: 'fields' }
  const used = new Set<string>()
  const fields: FormField[] = []
  for (const [index, raw] of rawFields.entries()) {
    const where = `Question ${index + 1}`
    const label = text(raw?.label, MAX_LABEL_LENGTH)
    if (!label) return { error: `${where}: write the question.`, field: `fields.${index}` }
    const type = FIELD_TYPES.includes(raw?.type) ? (raw.type as FieldType) : 'text'
    // Keep an id the form already had (answers already saved use it); give new questions the next free one
    let id = isFieldId(raw?.id) && !used.has(raw.id) ? String(raw.id) : ''
    if (!id) id = nextFieldId(new Set([...used, ...rawFields.map((f: any) => (isFieldId(f?.id) ? String(f.id) : '')).filter(Boolean)]))
    used.add(id)
    const field: FormField = { id, label, type, required: raw?.required === true }
    const hint = text(raw?.hint, 120)
    if (hint) field.hint = hint
    if (type === 'choice' || type === 'multi') {
      const options = [...new Set((Array.isArray(raw?.options) ? raw.options : []).map((o: unknown) => text(o, 200)).filter(Boolean))] as string[]
      if (options.length < 2) return { error: `${where}: add at least two choices.`, field: `fields.${index}` }
      if (options.length > MAX_OPTIONS) return { error: `${where}: up to ${MAX_OPTIONS} choices.`, field: `fields.${index}` }
      const long = options.find((o) => o.length > MAX_OPTION_LENGTH)
      if (long) return { error: `${where}: "${long.slice(0, 40)}…" is too long. WhatsApp shows up to ${MAX_OPTION_LENGTH} letters for a choice.`, field: `fields.${index}` }
      field.options = options
    }
    fields.push(field)
  }
  return {
    value: {
      name,
      intro: longText(body?.intro, MAX_INTRO_LENGTH),
      fields,
      thanks: longText(body?.thanks, MAX_THANKS_LENGTH),
      stageOnFill: isUuid(body?.stageOnFill) ? String(body.stageOnFill) : null,
      active: body?.active !== false,
    },
  }
}

/** A saved form's questions, read forgivingly (old or hand-edited rows never break a screen). */
export function readFields(value: unknown): FormField[] {
  const list = Array.isArray(value) ? value : []
  const out: FormField[] = []
  for (const raw of list) {
    if (!raw || !isFieldId(raw.id) || !String(raw.label || '').trim()) continue
    const type = FIELD_TYPES.includes(raw.type) ? (raw.type as FieldType) : 'text'
    const field: FormField = { id: raw.id, label: String(raw.label), type, required: raw.required === true }
    if (raw.hint) field.hint = String(raw.hint)
    if (type === 'choice' || type === 'multi') field.options = (Array.isArray(raw.options) ? raw.options : []).map(String).filter(Boolean)
    out.push(field)
  }
  return out.slice(0, MAX_FIELDS)
}

export function snapshotOf(form: { name?: unknown; intro?: unknown; thanks?: unknown; fields?: unknown }): FormSnapshot {
  return { name: String(form.name || 'Form'), intro: String(form.intro || ''), thanks: String(form.thanks || ''), fields: readFields(form.fields) }
}

// ── Answers ─────────────────────────────────────────────────────────────────

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** A typed date as YYYY-MM-DD, or null. WhatsApp's date picker may also send a time in milliseconds. */
export function readDate(value: unknown): string | null {
  const raw = String(value ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const at = Date.parse(`${raw}T00:00:00Z`)
    return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === raw ? raw : null
  }
  if (/^\d{10,13}$/.test(raw)) {
    const ms = raw.length === 10 ? Number(raw) * 1000 : Number(raw)
    return Number.isFinite(ms) ? istDate(ms) : null
  }
  return null
}

/**
 * The customer's answers, checked against the questions. `lenient` (answers from WhatsApp, which already checked them)
 * drops a value that does not fit instead of refusing the whole form.
 */
export function cleanAnswers(fields: FormField[], raw: any, options: { lenient?: boolean; fileFolder?: (fieldId: string) => string } = {}): { value: Answers } | { error: string; field: string } {
  const answers: Answers = {}
  const source = raw && typeof raw === 'object' ? raw : {}
  for (const field of fields) {
    const value = source[field.id]
    const missing = () => (field.required && !options.lenient ? { error: `Please answer "${field.label}".`, field: field.id } : null)
    if (field.type === 'file') {
      // Only files uploaded into this request's own folder for this question (never another customer's)
      const folder = options.fileFolder?.(field.id)
      const paths = folder ? [...new Set((Array.isArray(value) ? value : value ? [value] : []).map((v: unknown) => String(v)))]
        .filter((p) => p.startsWith(folder) && !p.slice(folder.length).includes('/') && Boolean(FILE_ENDINGS[fileEndingOf(p)])).slice(0, MAX_FILES_PER_QUESTION) : []
      if (!paths.length) { const problem = missing(); if (problem) return problem; continue }
      answers[field.id] = paths
      continue
    }
    if (field.type === 'multi') {
      const picked = (Array.isArray(value) ? value : value ? [value] : []).map((v: unknown) => String(v)).filter((v: string) => field.options?.includes(v))
      if (!picked.length) { const problem = missing(); if (problem) return problem; continue }
      answers[field.id] = [...new Set(picked)] as string[]
      continue
    }
    const typed = field.type === 'long' ? longText(value, MAX_ANSWER_LENGTH) : text(value, MAX_ANSWER_LENGTH)
    if (!typed) { const problem = missing(); if (problem) return problem; continue }
    const bad = (message: string) => (options.lenient ? null : { error: message, field: field.id })
    if (field.type === 'choice') {
      if (!field.options?.includes(typed)) { const problem = bad(`Please pick one of the choices for "${field.label}".`); if (problem) return problem; continue }
    } else if (field.type === 'email') {
      if (!EMAIL.test(typed)) { const problem = bad(`"${field.label}" needs an email address like name@example.com.`); if (problem) return problem; continue }
    } else if (field.type === 'phone') {
      const digits = typed.replace(/\D/g, '')
      if (digits.length < 7 || digits.length > 15) { const problem = bad(`"${field.label}" needs a phone number.`); if (problem) return problem; continue }
    } else if (field.type === 'number') {
      if (!/^-?\d+(\.\d+)?$/.test(typed.replace(/,/g, ''))) { const problem = bad(`"${field.label}" needs a number.`); if (problem) return problem; continue }
    } else if (field.type === 'date') {
      const day = readDate(typed)
      if (!day) { const problem = bad(`"${field.label}" needs a date.`); if (problem) return problem; continue }
      answers[field.id] = day
      continue
    }
    answers[field.id] = typed
  }
  return { value: answers }
}

/** "2 Dec 2026" for a stored date answer. */
function dayText(day: string): string {
  const at = Date.parse(`${day}T00:00:00Z`)
  if (!Number.isFinite(at)) return day
  return new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** The answers in question order, as words for the deal sheet and the deal's history. */
export function answerRows(fields: FormField[], answers: unknown): { id: string; label: string; value: string; files?: string[] }[] {
  const source = answers && typeof answers === 'object' ? (answers as Record<string, unknown>) : {}
  return fields.map((field) => {
    const value = source[field.id]
    if (field.type === 'file') {
      const files = (Array.isArray(value) ? value : []).map(String)
      return { id: field.id, label: field.label, value: files.map(fileNameOf).join(', '), files }
    }
    const words = Array.isArray(value) ? value.map(String).join(', ') : field.type === 'date' && value ? dayText(String(value)) : String(value ?? '')
    return { id: field.id, label: field.label, value: words }
  })
}

/** "Budget: 5 lakh · City: Hyderabad" (first few answers) for the deal's history line. */
export function answersSummary(fields: FormField[], answers: unknown, max = 4): string {
  return answerRows(fields, answers).filter((row) => row.value).slice(0, max)
    .map((row) => `${row.label}: ${row.files ? `${row.files.length} file${row.files.length === 1 ? '' : 's'}` : row.value.slice(0, 80)}`).join(' · ')
}

// ── WhatsApp form (a Meta Flow made from the same questions) ────────────────

const FIELDS_PER_SCREEN = 8
const optionId = (index: number) => `o${index + 1}`

/** The Flow screens for a form, to compile with compileMetaFlowJSON. Up to 8 questions per screen. */
export function formScreens(form: { name: string; intro?: string; fields: FormField[] }): MetaFlowScreen[] {
  const screens: MetaFlowScreen[] = []
  const title = form.name.slice(0, 30) || 'Form'
  for (let start = 0, part = 0; start < form.fields.length; start += FIELDS_PER_SCREEN, part++) {
    const children: MetaFormField[] = []
    if (part === 0 && form.intro?.trim()) children.push({ id: 'intro', type: 'TextBody', label: form.intro.trim().slice(0, 4096), name: '' } as MetaFormField)
    for (const field of form.fields.slice(start, start + FIELDS_PER_SCREEN)) {
      if (field.type === 'file') continue // forms that ask for a file go as a link (asksForFile)
      const base = { id: field.id, name: field.id, label: field.label, required: field.required, ...(field.hint ? { helperText: field.hint.slice(0, 80) } : {}) }
      // WhatsApp allows 30 letters on a choice question's label: a longer question goes above it as text
      if ((field.type === 'choice' || field.type === 'multi') && field.label.length > 30) {
        children.push({ id: `${field.id}_q`, type: 'TextCaption', label: field.label, name: '' } as MetaFormField)
        base.label = field.type === 'multi' ? 'Pick any' : 'Pick one'
      }
      if (field.type === 'long') children.push({ ...base, type: 'TextArea' } as MetaFormField)
      else if (field.type === 'date') children.push({ ...base, type: 'DatePicker' } as MetaFormField)
      else if (field.type === 'choice') children.push({ ...base, type: 'RadioGroup', options: (field.options || []).map((title, i) => ({ id: optionId(i), title })) } as MetaFormField)
      else if (field.type === 'multi') children.push({ ...base, type: 'CheckboxGroup', options: (field.options || []).map((title, i) => ({ id: optionId(i), title })) } as MetaFormField)
      else children.push({ ...base, type: 'TextInput', input_type: field.type === 'number' ? 'number' : field.type === 'email' ? 'email' : field.type === 'phone' ? 'phone' : 'text' } as MetaFormField)
    }
    screens.push({ id: `STEP_${String.fromCharCode(65 + part)}`, title, layout: { type: 'SingleColumnLayout', children } })
  }
  return screens
}

/** The answers from a filled WhatsApp form (choice ids back to their words), checked like the web form's. */
export function answersFromWhatsApp(fields: FormField[], response: Record<string, unknown> | null | undefined): Answers {
  const raw: Record<string, unknown> = {}
  const source = response || {}
  const titleOf = (field: FormField, id: unknown) => {
    const match = /^o(\d+)$/.exec(String(id ?? ''))
    return match ? field.options?.[Number(match[1]) - 1] : undefined
  }
  for (const field of fields) {
    const value = source[field.id]
    if (value === undefined || value === null) continue
    if (field.type === 'choice') raw[field.id] = titleOf(field, value) ?? String(value)
    else if (field.type === 'multi') raw[field.id] = (Array.isArray(value) ? value : [value]).map((v) => titleOf(field, v) ?? String(v))
    else raw[field.id] = value
  }
  const checked = cleanAnswers(fields, raw, { lenient: true })
  return 'value' in checked ? checked.value : {}
}

/** A short fingerprint of what the WhatsApp form shows: when it changes, a new WhatsApp form is published. */
export function formHash(form: { name: string; intro?: string; fields: FormField[] }): string {
  const source = JSON.stringify({ n: form.name, i: form.intro || '', f: form.fields.map((f) => [f.id, f.label, f.type, f.required, f.options || [], f.hint || '']) })
  let hash = 0x811c9dc5
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** The token WhatsApp sends back with a filled form names the request: "lf:<request id>". */
export const formFlowToken = (requestId: string) => `lf:${requestId}`
export function requestFromFlowToken(token: unknown): string | null {
  const match = /^lf:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(String(token ?? ''))
  return match ? match[1].toLowerCase() : null
}

// ── Requests ────────────────────────────────────────────────────────────────

export type RequestStatus = 'sent' | 'opened' | 'filled' | 'cancelled'
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { sent: 'Sent', opened: 'Opened', filled: 'Filled', cancelled: 'Cancelled' }

export const isFormLinkToken = (token: unknown) => /^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))

export function requestStatus(row: { status?: unknown }): RequestStatus {
  const status = String(row.status || 'sent')
  return (['sent', 'opened', 'filled', 'cancelled'] as const).includes(status as RequestStatus) ? (status as RequestStatus) : 'sent'
}

/** The message that carries a form's link. */
export function formMessage(input: { customer?: string | null; business?: string | null; form: string; link: string }): string {
  const first = String(input.customer || '').trim().split(/\s+/)[0]
  const hello = first ? `Hi ${first}` : 'Hi'
  return `${hello}, please fill in this short form${input.business ? ` for ${input.business}` : ''}: ${input.form}\n${input.link}`
}

/** The words on the button that opens a WhatsApp form (WhatsApp allows 20 characters). */
export const FORM_BUTTON = 'Fill the form'

// ── Starting points for a new form ──────────────────────────────────────────

/** Ready-made forms the builder offers, so nobody starts from a blank page. */
export const FORM_STARTERS: { key: string; name: string; intro: string; thanks: string; fields: Omit<FormField, 'id'>[] }[] = [
  {
    key: 'requirement',
    name: 'Your requirement',
    intro: 'Tell us what you need, and we will send the best price.',
    thanks: 'Thank you! We will call you with the details soon.',
    fields: [
      { label: 'Your name', type: 'text', required: true },
      { label: 'What are you looking for?', type: 'long', required: true },
      { label: 'Budget', type: 'choice', required: false, options: ['Under ₹50,000', '₹50,000 to ₹2 lakh', '₹2 lakh to ₹10 lakh', 'Above ₹10 lakh'] },
      { label: 'When do you need it?', type: 'choice', required: false, options: ['This week', 'This month', 'In 1 to 3 months', 'Just looking'] },
      { label: 'City', type: 'text', required: false },
    ],
  },
  {
    key: 'visit',
    name: 'Book a visit',
    intro: 'Pick a day that suits you and we will confirm the time.',
    thanks: 'Thank you! We will confirm your visit on WhatsApp.',
    fields: [
      { label: 'Your name', type: 'text', required: true },
      { label: 'Preferred day', type: 'date', required: true },
      { label: 'Preferred time', type: 'choice', required: true, options: ['Morning', 'Afternoon', 'Evening'] },
      { label: 'Address or area', type: 'long', required: false },
    ],
  },
  {
    key: 'documents',
    name: 'Details for your order',
    intro: 'We need a few details to prepare your order and bill.',
    thanks: 'Thank you! We have your details.',
    fields: [
      { label: 'Full name', type: 'text', required: true },
      { label: 'Email', type: 'email', required: false },
      { label: 'Company name', type: 'text', required: false },
      { label: 'GSTIN (if you have one)', type: 'text', required: false },
      { label: 'Billing address', type: 'long', required: true },
    ],
  },
]
