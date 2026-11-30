/**
 * Past deals with their real dates (owner, 30 Nov 2026: "add historical data to the sales pipeline"). A deal from before
 * WAMA keeps the day it came in and the day it was won or lost, so the reports count it in the right month.
 * Browser-safe, no database: the New deal form, the deal sheet, the import and the reports share these rules.
 */

import { istDate } from '../salon/spoken'
import { realDate } from './rules'

/** The earliest day a deal can have (older records are almost always a typing mistake). */
export const FIRST_DAY = '2000-01-01'

/**
 * A day ("2026-10-05") or day and time ("2026-10-05T15:30", India time) → an ISO moment, or null when it is not a real
 * day, before 2000, or after today. Today means now; another day without a time means noon that day (so it never
 * slips into the day before or after in any time zone).
 */
export function pastMoment(value: unknown, now = Date.now()): string | null {
  const raw = String(value ?? '').trim()
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?$/)
  if (!match || !realDate(match[1]) || match[1] < FIRST_DAY) return null
  const today = istDate(now)
  if (match[1] > today) return null
  if (match[2] !== undefined) {
    if (Number(match[2]) > 23 || Number(match[3]) > 59) return null
    const at = Date.parse(`${match[1]}T${match[2]}:${match[3]}:00+05:30`)
    return new Date(Math.min(at, now)).toISOString()
  }
  if (match[1] === today) return new Date(now).toISOString()
  return new Date(`${match[1]}T12:00:00+05:30`).toISOString()
}

/** The day a deal closed, for Won / Lost: blank = now; never before it came in (the same day is moved to after it). */
export function closedMoment(day: unknown, createdAt: string | null | undefined, now = Date.now()): { at: string } | { error: string } {
  if (day === undefined || day === null || day === '') return { at: new Date(now).toISOString() }
  const at = pastMoment(day, now)
  if (!at) return { error: 'Pick the day it closed: today or a day before.' }
  const created = createdAt ? Date.parse(createdAt) : NaN
  if (Number.isFinite(created) && istDate(at) < istDate(created)) {
    return { error: `It cannot close before it came in (${niceDay(istDate(created))}). Change "Came in on" first.` }
  }
  return { at: Number.isFinite(created) && Date.parse(at) < created ? new Date(Math.min(created, now)).toISOString() : at }
}

export type PastOutcome = 'active' | 'won' | 'lost'

export interface PastDeal { createdAt: string | null; status: PastOutcome; closedAt: string | null; reason: string | null }

/** "An old deal" from the New deal form: { came_in_on, outcome, closed_on, reason }. */
export function cleanPastDeal(raw: any, now = Date.now()): { value: PastDeal } | { error: string; field: string } {
  const cameIn = raw?.came_in_on
  let createdAt: string | null = null
  if (cameIn !== undefined && cameIn !== null && cameIn !== '') {
    createdAt = pastMoment(cameIn, now)
    if (!createdAt) return { error: 'Pick the day the deal came in: today or a day before.', field: 'came_in_on' }
  }
  const outcome = raw?.outcome === 'won' || raw?.outcome === 'lost' ? raw.outcome : 'active'
  if (outcome === 'active') return { value: { createdAt, status: 'active', closedAt: null, reason: null } }
  const closed = closedMoment(raw?.closed_on, createdAt, now)
  if ('error' in closed) return { error: closed.error, field: 'closed_on' }
  const reason = String(raw?.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null
  if (outcome === 'lost' && !reason) return { error: 'Say why the deal was lost, so the reports can show it.', field: 'reason' }
  return { value: { createdAt, status: outcome, closedAt: closed.at, reason } }
}

/** "5 Oct 2026" */
export function niceDay(day: string): string {
  const date = new Date(`${day}T12:00:00+05:30`)
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : day
}

// ── Month by month ──────────────────────────────────────────────────────────

export interface MonthRow {
  /** "2026-10" */
  month: string
  /** "Oct 2026" */
  label: string
  /** Deals that came in that month */
  created: number
  won: number
  wonValue: number
  lost: number
  winRate: number | null
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthOf = (at: string | null | undefined) => (at && Number.isFinite(Date.parse(at)) ? istDate(at).slice(0, 7) : null)
const previousMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/**
 * Every month (India time) from the first deal to this month, at most `limit` months back: deals in, won (and their
 * value), lost and the win rate. Months with nothing in them are kept, so the chart shows quiet months too.
 */
export function monthlyHistory(
  leads: { created_at: string; status: string; won_at?: string | null; lost_at?: string | null; value?: number | string | null }[],
  now = Date.now(),
  limit = 60,
): MonthRow[] {
  const rows = new Map<string, MonthRow>()
  const thisMonth = istDate(now).slice(0, 7)
  let first = thisMonth
  for (const lead of leads) {
    for (const month of [monthOf(lead.created_at), lead.status === 'won' ? monthOf(lead.won_at) : null, lead.status === 'lost' ? monthOf(lead.lost_at) : null]) {
      if (month && month < first) first = month
    }
  }
  let month = thisMonth
  for (let i = 0; i < limit; i++) {
    const [y, m] = month.split('-').map(Number)
    rows.set(month, { month, label: `${MONTH_NAMES[m - 1]} ${y}`, created: 0, won: 0, wonValue: 0, lost: 0, winRate: null })
    if (month <= first) break
    month = previousMonth(month)
  }
  for (const lead of leads) {
    const created = rows.get(monthOf(lead.created_at) || '')
    if (created) created.created++
    if (lead.status === 'won') {
      const row = rows.get(monthOf(lead.won_at) || '')
      if (row) { row.won++; row.wonValue = Math.round((row.wonValue + (Number(lead.value) || 0)) * 100) / 100 }
    } else if (lead.status === 'lost') {
      const row = rows.get(monthOf(lead.lost_at) || '')
      if (row) row.lost++
    }
  }
  return [...rows.values()].reverse().map((row) => ({ ...row, winRate: row.won + row.lost ? Math.round((row.won / (row.won + row.lost)) * 100) : null }))
}
