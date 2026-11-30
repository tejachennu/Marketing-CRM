/**
 * Deals from a spreadsheet (owner, 30 Nov 2026: "import deals"). Pure and browser-safe: the upload screen shows the same
 * check the server makes before saving.
 *
 * - Columns are found by their heading, in the words people write ("Name", "Mobile", "Amount", "Stage"…), in any order
 *   and case. Each row needs a customer: a name or a phone number.
 * - Amounts can be written like "₹1,50,000", "1.5 lakh", "2 cr" or "75k". Dates like 05/12/2026 (day first), 2026-12-05,
 *   "5 Dec 2026", or an Excel date cell.
 * - Stage and owner are matched by name to the workspace's stages and team; Won / Lost in the stage column close the deal.
 */

import { followUpMoment, PRIORITIES, realDate, SOURCES, type Priority } from './rules'

export const MAX_DEAL_ROWS = 500

export const DEAL_COLUMNS = [
  { key: 'title', heading: 'Deal name', names: ['deal', 'deal name', 'title', 'lead', 'lead name', 'opportunity', 'requirement', 'subject', 'enquiry', 'inquiry'] },
  { key: 'name', heading: 'Customer name', names: ['name', 'customer', 'customer name', 'contact', 'contact name', 'full name', 'client', 'client name', 'person'] },
  { key: 'phone', heading: 'Phone', names: ['phone', 'mobile', 'phone number', 'mobile number', 'mobile no', 'phone no', 'whatsapp', 'whatsapp number', 'contact number', 'number', 'cell'] },
  { key: 'email', heading: 'Email', names: ['email', 'email id', 'e-mail', 'mail'] },
  { key: 'company', heading: 'Company', names: ['company', 'company name', 'business', 'business name', 'firm', 'organisation', 'organization', 'shop'] },
  { key: 'value', heading: 'Value', names: ['value', 'amount', 'deal value', 'budget', 'price', 'expected value', 'deal amount', 'value (₹)', 'amount (₹)'] },
  { key: 'stage', heading: 'Stage', names: ['stage', 'status', 'pipeline stage', 'deal stage'] },
  { key: 'source', heading: 'Source', names: ['source', 'lead source', 'channel', 'came from'] },
  { key: 'priority', heading: 'Priority', names: ['priority', 'temperature', 'rating', 'hot/warm/cold', 'lead type'] },
  { key: 'owner', heading: 'Owner', names: ['owner', 'assigned to', 'salesperson', 'sales person', 'agent', 'assignee', 'handled by', 'executive'] },
  { key: 'follow_up', heading: 'Next follow-up', names: ['next follow-up', 'next follow up', 'follow-up', 'follow up', 'follow up date', 'follow-up date', 'callback', 'call back', 'next call'] },
  { key: 'close_date', heading: 'Expected close', names: ['expected close', 'expected close date', 'close date', 'closing date'] },
  { key: 'product', heading: 'Product or service', names: ['product', 'service', 'product or service', 'product/service', 'interested in', 'item'] },
  { key: 'notes', heading: 'Notes', names: ['notes', 'note', 'remarks', 'remark', 'comments', 'comment', 'description', 'details'] },
] as const

export type DealColumn = (typeof DEAL_COLUMNS)[number]['key']

export interface ImportedDeal {
  /** The sheet's row number (headings are row 1) */
  line: number
  title: string
  contact: { name: string; phone: string | null; email: string | null; company: string | null }
  value: number | null
  /** null: the default stage picked on the screen */
  stageId: string | null
  status: 'active' | 'won' | 'lost'
  priority: Priority
  source: string
  /** undefined: nobody named (the screen's choice applies); a team member's id when named */
  ownerId?: string
  next_follow_up_at: string | null
  expected_close_date: string | null
  product_service: string | null
  notes: string | null
}

export interface DealImportCheck {
  deals: ImportedDeal[]
  /** "Row 4: give a customer name or a phone number" (the row is left out) */
  errors: string[]
  /** "Row 6: stage "Hot" is not one of yours, so it goes to the first stage" (the row is kept) */
  warnings: string[]
  /** Headings that were not understood (ignored) */
  ignored: string[]
}

const squash = (value: unknown) => String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
const text = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

export function mapDealHeadings(headings: unknown[]): { map: Partial<Record<DealColumn, number>>; ignored: string[] } {
  const map: Partial<Record<DealColumn, number>> = {}
  const ignored: string[] = []
  headings.forEach((raw, index) => {
    const h = squash(raw).replace(/[:*]+$/, '')
    if (!h) return
    const column = DEAL_COLUMNS.find((c) => (c.names as readonly string[]).includes(h))
    if (column && map[column.key] === undefined) map[column.key] = index
    else ignored.push(String(raw).trim())
  })
  return { map, ignored }
}

/** A phone number in international form: "+919876543210" (10-digit Indian numbers get +91); null when it is not one. */
export function sheetPhone(value: unknown): string | null {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  if (raw.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`
  return null
}

/** "₹1,50,000", "1.5 lakh", "2 cr", "75k", 85000 → the number; '' → null; NaN when it cannot be read. */
export function sheetAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN
  const raw = String(value ?? '').toLowerCase().replace(/₹|rs\.?|inr|\/-|,/g, '').trim()
  if (!raw) return null
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(k|thousand|l|lac|lacs|lakh|lakhs|cr|crore|crores)?$/)
  if (!match) return NaN
  const unit = match[2] || ''
  const times = /^k|thousand/.test(unit) ? 1_000 : /^l/.test(unit) ? 1_00_000 : /^cr/.test(unit) ? 1_00_00_000 : 1
  return Math.round(Number(match[1]) * times * 100) / 100
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')

/**
 * A date (and maybe a time) from a sheet → "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" (India time); null when empty, '' when it
 * cannot be read. Day comes first in 05/12/2026 (Indian way). Excel date cells arrive as day numbers (1 = 1 Jan 1900).
 */
export function sheetDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') {
    if (value < 20000 || value > 80000) return ''
    const ms = Math.round((value - 25569) * 86_400_000)
    const date = new Date(ms)
    const day = date.toISOString().slice(0, 10)
    const minutes = Math.round((value % 1) * 1440)
    return minutes ? `${day}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}` : day
  }
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : ''
  const raw = String(value).trim().toLowerCase().replace(/\s+/g, ' ')
  const time = raw.match(/(\d{1,2}):(\d{2})\s*(am|pm)?$/)
  let hh = time ? Number(time[1]) : 0
  if (time?.[3] === 'pm' && hh < 12) hh += 12
  if (time?.[3] === 'am' && hh === 12) hh = 0
  const clock = time && hh <= 23 && Number(time[2]) <= 59 ? `T${pad(hh)}:${time[2]}` : ''
  const datePart = time ? raw.slice(0, time.index).replace(/[,\s]+$/, '').trim() : raw
  let y = 0, m = 0, d = 0
  let found = datePart.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (found) { y = +found[1]; m = +found[2]; d = +found[3] }
  else if ((found = datePart.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) { d = +found[1]; m = +found[2]; y = +found[3] }
  else if ((found = datePart.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3})[a-z]*,? (\d{2,4})$/))) { d = +found[1]; m = MONTHS.indexOf(found[2]) + 1; y = +found[3] }
  else if ((found = datePart.match(/^([a-z]{3})[a-z]* (\d{1,2})(?:st|nd|rd|th)?,? (\d{2,4})$/))) { m = MONTHS.indexOf(found[1]) + 1; d = +found[2]; y = +found[3] }
  else return ''
  if (y < 100) y += 2000
  const day = `${y}-${pad(m)}-${pad(d)}`
  return m >= 1 && realDate(day) ? `${day}${clock}` : ''
}

const PRIORITY_WORDS: Record<string, Priority> = { hot: 'high', high: 'high', urgent: 'high', warm: 'medium', medium: 'medium', normal: 'medium', cold: 'low', low: 'low' }

/** "Instagram" → social_media, "Walk in" → walk_in, "Facebook ad" → social_media; unknown words are kept as typed. */
export function sheetSource(value: unknown): string {
  const raw = squash(value)
  if (!raw) return 'other'
  const known = SOURCES.find((s) => s.value === raw.replace(/[\s-]+/g, '_') || s.label.toLowerCase() === raw)
  if (known) return known.value
  if (/insta|facebook|fb|social|meta|youtube/.test(raw)) return 'social_media'
  if (/whats ?app/.test(raw)) return 'whatsapp'
  if (/web|google|online|site/.test(raw)) return 'website'
  if (/refer|friend/.test(raw)) return 'referral'
  if (/walk/.test(raw)) return 'walk_in'
  if (/call|phone/.test(raw)) return 'phone'
  return raw.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'other'
}

export interface ImportContext {
  stages: { id: string; name: string }[]
  team: { id: string; full_name: string | null; email: string | null }[]
  now?: number
}

/** A team member by email, full name, or a first name only one person has. */
export function findPerson(team: ImportContext['team'], value: unknown) {
  const raw = squash(value)
  if (!raw) return null
  const byEmail = team.find((m) => squash(m.email) === raw)
  if (byEmail) return byEmail
  const byName = team.filter((m) => squash(m.full_name) === raw)
  if (byName.length === 1) return byName[0]
  const byFirst = team.filter((m) => squash(m.full_name).split(' ')[0] === raw)
  return byFirst.length === 1 ? byFirst[0] : null
}

/** The sheet as rows (first row = headings) → deals to save, and what is wrong, row by row. */
export function checkDealImport(rows: unknown[][], context: ImportContext): DealImportCheck {
  const [headings = [], ...body] = Array.isArray(rows) ? rows : []
  const { map, ignored } = mapDealHeadings(Array.isArray(headings) ? headings : [])
  const errors: string[] = []
  const warnings: string[] = []
  if (map.name === undefined && map.phone === undefined) {
    return { deals: [], errors: ['The first row needs a heading for the customer: Customer name or Phone (download the sample to see all of them).'], warnings, ignored }
  }
  const now = context.now ?? Date.now()
  const filled = body.map((row, i) => ({ row, line: i + 2 })).filter(({ row }) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim()))
  if (filled.length > MAX_DEAL_ROWS) errors.push(`Only the first ${MAX_DEAL_ROWS} deals are taken. Split the sheet for more.`)
  const stageByName = new Map(context.stages.map((s) => [squash(s.name), s.id]))
  const deals: ImportedDeal[] = []

  for (const { row, line } of filled.slice(0, MAX_DEAL_ROWS)) {
    const cell = (key: DealColumn) => (map[key] === undefined ? '' : (row as unknown[])[map[key]!])
    const where = `Row ${line}`
    const name = text(cell('name'), 120)
    const company = text(cell('company'), 120) || null
    const rawPhone = String(cell('phone') ?? '').trim()
    const phone = sheetPhone(rawPhone)
    if (rawPhone && !phone) { errors.push(`${where}: "${rawPhone}" is not a phone number (write it with the country code, or 10 digits for India).`); continue }
    if (!name && !phone) { errors.push(`${where}: give a customer name or a phone number.`); continue }
    const email = text(cell('email'), 120).toLowerCase()
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errors.push(`${where}: "${email}" is not an email address.`); continue }

    const value = sheetAmount(cell('value'))
    if (Number.isNaN(value) || (value !== null && (value < 0 || value > 1_00_00_00_000))) { errors.push(`${where}: the value "${String(cell('value')).trim()}" is not an amount.`); continue }

    const product = text(cell('product'), 120) || null
    const who = name || company || phone!
    const title = text(cell('title'), 120) || (product ? `${product} · ${who}` : `Deal with ${who}`).slice(0, 120)

    let stageId: string | null = null
    let status: ImportedDeal['status'] = 'active'
    const stageText = squash(cell('stage'))
    if (stageText) {
      if (/^(closed )?won$|^converted$/.test(stageText)) status = 'won'
      else if (/^(closed )?lost$|^dropped$|^not interested$/.test(stageText)) status = 'lost'
      else if (stageByName.has(stageText)) stageId = stageByName.get(stageText)!
      else warnings.push(`${where}: stage "${String(cell('stage')).trim()}" is not one of yours, so it goes to the stage you pick below.`)
    }

    const priorityText = squash(cell('priority'))
    const priority = PRIORITY_WORDS[priorityText] || (PRIORITIES as readonly string[]).find((p) => p === priorityText) as Priority | undefined
    if (priorityText && !priority) warnings.push(`${where}: priority "${String(cell('priority')).trim()}" was read as Warm (use Hot, Warm or Cold).`)

    let ownerId: string | undefined
    const ownerText = String(cell('owner') ?? '').trim()
    if (ownerText) {
      const person = findPerson(context.team, ownerText)
      if (person) ownerId = person.id
      else warnings.push(`${where}: "${ownerText}" is not in your team, so the deal goes to the owner you pick below.`)
    }

    const followRaw = cell('follow_up')
    const followDate = sheetDate(followRaw)
    let next: string | null = null
    if (followDate === '') warnings.push(`${where}: the follow-up date "${String(followRaw).trim()}" could not be read, so none is set.`)
    else if (followDate) next = followUpMoment(followDate, now)

    const closeRaw = cell('close_date')
    const closeDate = sheetDate(closeRaw)
    if (closeDate === '') warnings.push(`${where}: the close date "${String(closeRaw).trim()}" could not be read.`)

    deals.push({
      line, title,
      contact: { name, phone, email: email || null, company },
      value, stageId, status,
      priority: priority || 'medium',
      source: sheetSource(cell('source')),
      ...(ownerId ? { ownerId } : {}),
      next_follow_up_at: status === 'active' ? next : null,
      expected_close_date: closeDate ? closeDate.slice(0, 10) : null,
      product_service: product,
      notes: text(cell('notes'), 2000) || null,
    })
  }
  return { deals, errors, warnings, ignored }
}

/** The sample sheet (CSV) with every heading and three example rows. */
export function sampleDealsCsv(): string {
  const head = DEAL_COLUMNS.map((c) => c.heading)
  const rows = [
    ['500 shirts order', 'Rahul Mehta', '9876543210', 'rahul@mehtaexports.in', 'Mehta Exports', '85000', 'New lead', 'Referral', 'Hot', '', '05/12/2026 11:00', '31/12/2026', 'Printed T-shirts', 'Wants a sample first'],
    ['', 'Asha Rao', '+91 98123 45678', '', '', '1.5 lakh', 'Proposal sent', 'Instagram', 'Warm', '', '08/12/2026', '', 'Website + ads', ''],
    ['Monthly social media', 'Kavya', '9000012345', '', 'Kavya Boutique', '18k', 'Won', 'WhatsApp', '', '', '', '', '', 'Paid advance'],
  ]
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n'
}
