/**
 * Sales Pipeline extras (owner, 30 Nov 2026: "sales pipeline ni improve chyiu"; picked products and quotes, tasks and
 * reminders, import deals): the rules, with no database. Browser-safe: the deal sheet and the quote page use them too.
 *
 * - Products on a deal: lines with a count, a price, a discount % and a GST rate. The deal says whether its prices
 *   include GST (the default, like Front Desk bills and the shop) or GST is added on top (usual for business quotes).
 * - Quotes: a numbered copy of the lines (Q-0001…) the customer opens from a link, then accepts or declines.
 * - Tasks: "Call about the price", due at a time (India time), done with a tick.
 */

import { addDays, istDate } from '../salon/spoken'
import { followUpMoment } from './rules'

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100

// ── Products on a deal ──────────────────────────────────────────────────────

/** GST rates a line can carry (the shop's list, plus 12 and 28 for older price lists). */
export const LINE_GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40] as const
export const MAX_LINES = 50
export const MAX_PRICE = 10_00_00_000 // ₹10 crore a unit
export const MAX_QUANTITY = 1_00_000

export interface DealItem {
  name: string
  quantity: number
  price: number
  discount_percent: number
  gst_rate: number
  /** The catalog product or Front Desk service it came from */
  product_id: string | null
  source: 'product' | 'service' | null
}

export interface LineAmounts {
  /** count × price */
  gross: number
  discount: number
  /** before GST */
  taxable: number
  gst: number
  total: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A number typed by a person: "1,250.50", "₹ 999", 3 → the number, or NaN. */
export function readAmount(value: unknown): number {
  if (typeof value === 'number') return value
  const text = String(value ?? '').replace(/[,\s₹]/g, '').trim()
  if (!text) return NaN
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
}

/** One line from the screen, checked. Errors say which line ("Line 2: …"). */
export function cleanItem(raw: any, index = 0): { value: DealItem } | { error: string } {
  const where = `Line ${index + 1}`
  const name = String(raw?.name ?? '').replace(/\s+/g, ' ').trim()
  if (!name) return { error: `${where}: write what it is.` }
  if (name.length > 120) return { error: `${where}: keep the name under 120 letters.` }
  const quantity = raw?.quantity === undefined || raw?.quantity === '' ? 1 : readAmount(raw.quantity)
  if (!Number.isFinite(quantity) || quantity <= 0) return { error: `${where}: the count must be more than 0.` }
  if (quantity > MAX_QUANTITY) return { error: `${where}: the count is too big.` }
  const price = raw?.price === undefined || raw?.price === '' ? 0 : readAmount(raw.price)
  if (!Number.isFinite(price) || price < 0) return { error: `${where}: write the price as a number.` }
  if (price > MAX_PRICE) return { error: `${where}: the price is too big.` }
  const discount = raw?.discount_percent === undefined || raw?.discount_percent === '' || raw?.discount_percent === null ? 0 : readAmount(raw.discount_percent)
  if (!Number.isFinite(discount) || discount < 0 || discount > 100) return { error: `${where}: the discount must be between 0 and 100%.` }
  const gst = raw?.gst_rate === undefined || raw?.gst_rate === '' || raw?.gst_rate === null ? 0 : readAmount(raw.gst_rate)
  if (!LINE_GST_RATES.includes(gst as any)) return { error: `${where}: choose a GST rate from the list.` }
  const source = raw?.source === 'product' || raw?.source === 'service' ? raw.source : null
  const productId = source && UUID.test(String(raw?.product_id || '')) ? String(raw.product_id) : null
  return { value: { name, quantity: round2(quantity), price: round2(price), discount_percent: round2(discount), gst_rate: gst, product_id: productId, source: productId ? source : null } }
}

/** Every line, checked: at most 50. */
export function cleanItems(raw: unknown): { value: DealItem[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'Send the lines as a list.' }
  if (raw.length > MAX_LINES) return { error: `A deal can have up to ${MAX_LINES} lines.` }
  const items: DealItem[] = []
  for (let i = 0; i < raw.length; i++) {
    const line = cleanItem(raw[i], i)
    if ('error' in line) return line
    items.push(line.value)
  }
  return { value: items }
}

/**
 * What a line comes to. Prices with GST in them: the line's total is the price after the discount, and GST is what is
 * left over the taxable amount (like Front Desk bills). Prices before GST: GST is added on top.
 */
export function lineAmounts(item: Pick<DealItem, 'quantity' | 'price' | 'discount_percent' | 'gst_rate'>, pricesIncludeGst: boolean): LineAmounts {
  const gross = round2(item.quantity * item.price)
  const discount = round2((gross * (item.discount_percent || 0)) / 100)
  const net = round2(gross - discount)
  const rate = Number(item.gst_rate) || 0
  if (pricesIncludeGst) {
    const taxable = round2(net / (1 + rate / 100))
    return { gross, discount, taxable, gst: round2(net - taxable), total: net }
  }
  const gst = round2((net * rate) / 100)
  return { gross, discount, taxable: net, gst, total: round2(net + gst) }
}

export interface ItemTotals {
  lines: LineAmounts[]
  subtotal: number
  discount: number
  taxable: number
  gst: number
  /** One row per GST rate that has an amount */
  gstByRate: { rate: number; taxable: number; gst: number }[]
  total: number
  count: number
}

export function itemTotals(items: Pick<DealItem, 'quantity' | 'price' | 'discount_percent' | 'gst_rate'>[], pricesIncludeGst: boolean): ItemTotals {
  const lines = items.map((item) => lineAmounts(item, pricesIncludeGst))
  const byRate = new Map<number, { taxable: number; gst: number }>()
  items.forEach((item, i) => {
    const rate = Number(item.gst_rate) || 0
    if (!rate) return
    const row = byRate.get(rate) || { taxable: 0, gst: 0 }
    row.taxable = round2(row.taxable + lines[i].taxable)
    row.gst = round2(row.gst + lines[i].gst)
    byRate.set(rate, row)
  })
  const sum = (key: keyof LineAmounts) => round2(lines.reduce((total, line) => total + line[key], 0))
  return {
    lines,
    subtotal: sum('gross'),
    discount: sum('discount'),
    taxable: sum('taxable'),
    gst: sum('gst'),
    gstByRate: [...byRate.entries()].sort((a, b) => a[0] - b[0]).map(([rate, row]) => ({ rate, ...row })),
    total: sum('total'),
    count: items.length,
  }
}

/** "3 items" / "Website package" for the deal's history and the board. */
export function itemsSummary(items: Pick<DealItem, 'name' | 'quantity'>[]): string {
  if (!items.length) return 'No products'
  if (items.length === 1) return items[0].quantity === 1 ? items[0].name : `${items[0].quantity} × ${items[0].name}`
  return `${items.length} items: ${items.slice(0, 2).map((i) => i.name).join(', ')}${items.length > 2 ? '…' : ''}`
}

// ── Quotes ──────────────────────────────────────────────────────────────────

export const QUOTE_STATUSES = ['sent', 'accepted', 'declined', 'cancelled'] as const
export type QuoteStatus = (typeof QUOTE_STATUSES)[number]
export const QUOTE_VALID_DAYS = [7, 15, 30] as const

/** "Q-0007" */
export const quoteNumber = (seq: number) => `Q-${String(Math.max(1, Math.floor(seq))).padStart(4, '0')}`

/** How long the quote is good for, and a note for the customer. */
export function cleanQuoteInput(raw: any, now = Date.now()): { value: { validUntil: string; note: string | null } } | { error: string; field: string } {
  const days = raw?.validDays === undefined || raw?.validDays === null || raw?.validDays === '' ? 15 : Number(raw.validDays)
  if (!Number.isInteger(days) || days < 1 || days > 90) return { error: 'A quote can be valid for 1 to 90 days.', field: 'validDays' }
  const note = String(raw?.note ?? '').trim()
  if (note.length > 1000) return { error: 'Keep the note under 1,000 letters.', field: 'note' }
  return { value: { validUntil: addDays(istDate(now), days), note: note || null } }
}

/** Where a quote stands for the customer and the team: past its date it is expired, unless already answered. */
export function quoteState(quote: { status: string; valid_until?: string | null }, now = Date.now()): QuoteStatus | 'expired' {
  const status = (QUOTE_STATUSES as readonly string[]).includes(quote.status) ? (quote.status as QuoteStatus) : 'sent'
  if (status === 'sent' && quote.valid_until && quote.valid_until < istDate(now)) return 'expired'
  return status
}

export const QUOTE_STATE_LABEL: Record<QuoteStatus | 'expired', string> = {
  sent: 'Waiting for answer', accepted: 'Accepted', declined: 'Declined', cancelled: 'Cancelled', expired: 'Expired',
}

/** The WhatsApp message that carries the quote link. */
export function quoteMessage(input: { customer?: string | null; business: string; number: string; total: string; link: string; validUntil?: string | null }): string {
  const first = String(input.customer || '').trim().split(/\s+/)[0]
  const until = input.validUntil ? ` It is valid till ${new Date(`${input.validUntil}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}.` : ''
  return `Hello${first ? ` ${first}` : ''}, here is your quote ${input.number} from ${input.business} for ${input.total}.${until}\n\nSee it and accept it here: ${input.link}`
}

/** A customer's answer on the quote page. */
export function cleanAnswer(raw: any): { value: { answer: 'accepted' | 'declined'; note: string | null } } | { error: string } {
  const answer = raw?.answer === 'accept' || raw?.answer === 'accepted' ? 'accepted' : raw?.answer === 'decline' || raw?.answer === 'declined' ? 'declined' : null
  if (!answer) return { error: 'Choose accept or decline.' }
  const note = String(raw?.note ?? '').replace(/\s+/g, ' ').trim()
  if (note.length > 500) return { error: 'Keep the message under 500 letters.' }
  return { value: { answer, note: note || null } }
}

/** Quote links: long and random, so they cannot be guessed. */
export const isQuoteToken = (token: unknown) => /^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))

// ── Tasks ───────────────────────────────────────────────────────────────────

export const TASK_KINDS = ['call', 'whatsapp', 'meeting', 'email', 'todo'] as const
export type TaskKind = (typeof TASK_KINDS)[number]
export const TASK_KIND_LABEL: Record<TaskKind, string> = { call: 'Call', whatsapp: 'WhatsApp', meeting: 'Meeting', email: 'Email', todo: 'To do' }

export interface TaskInput { title: string; kind: TaskKind; due_at: string | null; assigned_to?: string | null }

/** A task from the screen. `partial`: only the fields sent are checked (a change). */
export function cleanTask(raw: any, partial = false, now = Date.now()): { value: Partial<TaskInput> } | { error: string; field: string } {
  const value: Partial<TaskInput> = {}
  if (!partial || raw?.title !== undefined) {
    const title = String(raw?.title ?? '').replace(/\s+/g, ' ').trim()
    if (!title) return { error: 'Write what needs doing.', field: 'title' }
    if (title.length > 200) return { error: 'Keep it under 200 letters.', field: 'title' }
    value.title = title
  }
  if (!partial || raw?.kind !== undefined) {
    const kind = raw?.kind === undefined || raw?.kind === null || raw?.kind === '' ? 'todo' : String(raw.kind)
    if (!(TASK_KINDS as readonly string[]).includes(kind)) return { error: 'Choose what kind of task it is.', field: 'kind' }
    value.kind = kind as TaskKind
  }
  if (!partial || raw?.due_at !== undefined) {
    if (raw?.due_at === null || raw?.due_at === undefined || raw?.due_at === '') value.due_at = null
    else {
      const at = followUpMoment(raw.due_at, now)
      if (!at) return { error: 'Pick a real date and time.', field: 'due_at' }
      value.due_at = at
    }
  }
  if (raw?.assigned_to !== undefined) {
    if (raw.assigned_to === null || raw.assigned_to === '') value.assigned_to = null
    else if (!UUID.test(String(raw.assigned_to))) return { error: 'Choose who does it.', field: 'assigned_to' }
    else value.assigned_to = String(raw.assigned_to)
  }
  return { value }
}

export type TaskState = 'overdue' | 'today' | 'tomorrow' | 'later' | 'none' | 'done'

/** Where an open task stands, by India days (the same groups as follow-ups). */
export function taskState(task: { due_at?: string | null; done_at?: string | null }, now = Date.now()): TaskState {
  if (task.done_at) return 'done'
  if (!task.due_at) return 'none'
  const at = Date.parse(task.due_at)
  if (!Number.isFinite(at)) return 'none'
  const today = istDate(now)
  const day = istDate(at)
  if (day < today) return 'overdue'
  if (day === today) return at < now - 60 * 60_000 ? 'overdue' : 'today'
  if (day === addDays(today, 1)) return 'tomorrow'
  return 'later'
}

/** Tasks whose time came in the last 15 minutes: the pop-up reminder (checked every minute). */
export function tasksDueNow<T extends { due_at?: string | null; done_at?: string | null }>(tasks: T[], now = Date.now(), windowMs = 15 * 60_000): T[] {
  return tasks.filter((task) => {
    if (task.done_at || !task.due_at) return false
    const at = Date.parse(task.due_at)
    return Number.isFinite(at) && at <= now + 60_000 && at >= now - windowMs
  })
}
