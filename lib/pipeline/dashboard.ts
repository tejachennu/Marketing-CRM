/**
 * The Sales Pipeline dashboard for admins and managers (owner, 2 Dec 2026: "admin dashboard so he can see all the data
 * analytics, team performance too"): the rules, with no database. Browser-safe.
 *
 * It puts together what the other reports already count (pipelineReport for the range, teamBoard for today's work),
 * the forms sent from deals, and sales day by day (or week by week for long ranges).
 */

import { istDate } from '../salon/spoken'
import { requestStatus } from './forms-rules'

const inRange = (at: string | null | undefined, range: { start: string; end: string }) => Boolean(at && at >= range.start && at < range.end)
const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null)

export interface FormsReport {
  sent: number
  opened: number
  filled: number
  /** Filled out of sent, in the range (cancelled ones left out) */
  fillRate: number | null
  /** Median hours from sent to filled */
  hoursToFill: number | null
  byForm: { id: string | null; name: string; sent: number; filled: number; fillRate: number | null }[]
  byPerson: Record<string, { sent: number; filled: number }>
  waiting: number
}

/**
 * Forms sent in the range: how many were opened and filled, per form and per person who sent them. `waiting` counts
 * every form sent and not filled yet (any day), for the "still waiting" tile.
 */
export function formsReport(requests: { form_id?: string | null; form_name?: string | null; status?: string | null; sent_by?: string | null; sent_at?: string | null; opened_at?: string | null; filled_at?: string | null }[], range: { start: string; end: string }): FormsReport {
  const live = requests.filter((r) => requestStatus(r) !== 'cancelled')
  const inside = live.filter((r) => inRange(r.sent_at, range))
  const filled = inside.filter((r) => requestStatus(r) === 'filled')
  const opened = inside.filter((r) => r.opened_at || requestStatus(r) === 'filled')
  const forms = new Map<string, { id: string | null; name: string; sent: number; filled: number }>()
  const people: Record<string, { sent: number; filled: number }> = {}
  for (const r of inside) {
    const key = r.form_id || `name:${r.form_name || 'Form'}`
    const row = forms.get(key) || { id: r.form_id || null, name: r.form_name || 'Form', sent: 0, filled: 0 }
    row.sent++
    if (requestStatus(r) === 'filled') row.filled++
    forms.set(key, row)
    const who = r.sent_by || 'none'
    people[who] = people[who] || { sent: 0, filled: 0 }
    people[who].sent++
    if (requestStatus(r) === 'filled') people[who].filled++
  }
  const hours = filled.map((r) => (Date.parse(r.filled_at || '') - Date.parse(r.sent_at || '')) / 3_600_000).filter((h) => Number.isFinite(h) && h >= 0).sort((a, b) => a - b)
  const median = hours.length ? (hours.length % 2 ? hours[(hours.length - 1) / 2] : (hours[hours.length / 2 - 1] + hours[hours.length / 2]) / 2) : null
  return {
    sent: inside.length,
    opened: opened.length,
    filled: filled.length,
    fillRate: rate(filled.length, inside.length),
    hoursToFill: median === null ? null : Math.round(median * 10) / 10,
    byForm: [...forms.values()].map((row) => ({ ...row, fillRate: rate(row.filled, row.sent) })).sort((a, b) => b.sent - a.sent || a.name.localeCompare(b.name)),
    byPerson: people,
    waiting: live.filter((r) => requestStatus(r) === 'sent' || requestStatus(r) === 'opened').length,
  }
}

export interface DashboardPerson {
  id: string | null
  name: string
  role: string | null
  open: number
  openValue: number
  overdue: number
  dueToday: number
  won: number
  wonValue: number
  lost: number
  winRate: number | null
  formsSent: number
  formsFilled: number
  chats: number
  unreadChats: number
}

/**
 * One row per teammate for the dashboard: the range's won / lost / win rate (from the pipeline report), today's work
 * (from the team board) and the forms they sent. People with nothing at all are left out, "No owner" goes last.
 */
export function dashboardTeam(input: {
  team: { id: string; full_name?: string | null; email?: string | null; role?: string | null }[]
  byOwner: { id: string | null; name: string; open: number; openValue: number; won: number; wonValue: number; lost: number; winRate: number | null }[]
  board: { id: string | null; name: string; role?: string | null; overdue: number; dueToday: number; chats: number; unreadChats: number }[]
  forms: Record<string, { sent: number; filled: number }>
}): DashboardPerson[] {
  const rows = new Map<string, DashboardPerson>()
  const blank = (id: string | null, name: string, role: string | null): DashboardPerson => ({ id, name, role, open: 0, openValue: 0, overdue: 0, dueToday: 0, won: 0, wonValue: 0, lost: 0, winRate: null, formsSent: 0, formsFilled: 0, chats: 0, unreadChats: 0 })
  const rowOf = (id: string | null, name?: string) => {
    const key = id || 'none'
    let row = rows.get(key)
    if (!row) {
      const member = id ? input.team.find((m) => m.id === id) : null
      row = blank(id, id ? member?.full_name || member?.email || name || 'Former teammate' : 'No owner', member?.role || null)
      rows.set(key, row)
    }
    return row
  }
  for (const member of input.team) rowOf(member.id)
  for (const owner of input.byOwner) Object.assign(rowOf(owner.id, owner.name), { open: owner.open, openValue: owner.openValue, won: owner.won, wonValue: owner.wonValue, lost: owner.lost, winRate: owner.winRate })
  for (const person of input.board) Object.assign(rowOf(person.id, person.name), { overdue: person.overdue, dueToday: person.dueToday, chats: person.chats, unreadChats: person.unreadChats })
  for (const [id, counts] of Object.entries(input.forms)) Object.assign(rowOf(id === 'none' ? null : id), { formsSent: counts.sent, formsFilled: counts.filled })
  const busy = (r: DashboardPerson) => r.open + r.won + r.lost + r.formsSent + r.chats + r.overdue > 0
  return [...rows.values()]
    .filter((r) => r.id ? busy(r) || input.team.some((m) => m.id === r.id) : busy(r))
    .sort((a, b) => Number(!a.id) - Number(!b.id) || b.wonValue - a.wonValue || b.won - a.won || b.openValue - a.openValue || a.name.localeCompare(b.name))
}


export interface TrendPoint { key: string; label: string; created: number; won: number; wonValue: number }

const DAY_MS = 86_400_000

/**
 * Deals that came in and deals won, day by day in India time (week by week, from Monday, when the range is longer than
 * 62 days). Every day / week in the range is there, quiet ones with zeros.
 */
export function salesTrend(leads: { created_at: string; status: string; won_at?: string | null; value?: number | string | null }[], range: { start: string; end: string }): { by: 'day' | 'week'; points: TrendPoint[] } {
  const first = istDate(range.start)
  const last = istDate(Date.parse(range.end) - 1)
  const firstMs = Date.parse(`${first}T00:00:00Z`)
  const lastMs = Date.parse(`${last}T00:00:00Z`)
  if (!Number.isFinite(firstMs) || !Number.isFinite(lastMs) || lastMs < firstMs) return { by: 'day', points: [] }
  const by: 'day' | 'week' = (lastMs - firstMs) / DAY_MS > 62 ? 'week' : 'day'
  const keyOf = (day: string) => {
    if (by === 'day') return day
    const ms = Date.parse(`${day}T00:00:00Z`)
    const weekday = (new Date(ms).getUTCDay() + 6) % 7 // Monday = 0
    return new Date(ms - weekday * DAY_MS).toISOString().slice(0, 10)
  }
  const label = (key: string) => new Date(`${key}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const points = new Map<string, TrendPoint>()
  for (let ms = firstMs; ms <= lastMs; ms += DAY_MS) {
    const key = keyOf(new Date(ms).toISOString().slice(0, 10))
    if (!points.has(key)) points.set(key, { key, label: by === 'week' ? `Week of ${label(key)}` : label(key), created: 0, won: 0, wonValue: 0 })
  }
  const inside = (at: string | null | undefined) => Boolean(at && at >= range.start && at < range.end)
  for (const lead of leads) {
    if (inside(lead.created_at)) { const p = points.get(keyOf(istDate(lead.created_at))); if (p) p.created++ }
    if (lead.status === 'won' && inside(lead.won_at)) {
      const p = points.get(keyOf(istDate(lead.won_at!)))
      if (p) { p.won++; p.wonValue = Math.round((p.wonValue + (Number(lead.value) || 0)) * 100) / 100 }
    }
  }
  return { by, points: [...points.values()] }
}
