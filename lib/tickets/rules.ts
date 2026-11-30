/**
 * Tickets (owner, 30 Nov 2026: "improve the tickets flow"): the rules shared by the Tickets page, the ticket panel,
 * the inbox and the API. No imports: safe in the browser and in tests.
 *
 * A ticket is a chat the team must look at. It is made when the AI hands a chat over (the customer asked for a
 * person, the AI could not answer, a complaint), by a flow, by the AI assistant, or by a teammate from the chat.
 * Its life: open → someone has it → the team replies → solved (with a note of what was done, if they like). Solving
 * turns the AI back on in that chat when the business wants that (Settings → Chat and tickets).
 */

export type TicketStatus = 'open' | 'resolved'
export type TicketPriority = 'normal' | 'urgent'

/** The lists on the Tickets page (open tickets only). */
export type TicketView = 'all' | 'waiting' | 'urgent' | 'mine' | 'unassigned' | 'not_answered'
export const TICKET_VIEWS: TicketView[] = ['all', 'waiting', 'urgent', 'mine', 'unassigned', 'not_answered']
export const TICKET_VIEW_LABELS: Record<TicketView, string> = {
  all: 'All open',
  waiting: 'Need a reply',
  urgent: 'Urgent',
  mine: 'Yours',
  unassigned: 'No one has it',
  not_answered: 'AI could not answer',
}

/** "open" or "resolved". The old AI assistant wrote "active" and "closed": those read as the same. */
export function readTicketStatus(value: unknown): TicketStatus {
  return ['resolved', 'closed', 'solved', 'done'].includes(String(value || '').trim().toLowerCase()) ? 'resolved' : 'open'
}

export function readTicketView(value: unknown): TicketView {
  const v = String(value || '').trim().toLowerCase()
  return (TICKET_VIEWS as string[]).includes(v) ? (v as TicketView) : 'all'
}

export function readPriority(value: unknown): TicketPriority | null {
  const v = String(value || '').trim().toLowerCase()
  if (v === 'urgent' || v === 'high') return 'urgent'
  if (v === 'normal' || v === 'medium' || v === 'low') return 'normal'
  return null
}

export const NOTE_MAX = 500

/** What was done, written when solving ("Sent a new bill", "Refund given"). Empty = no note. */
export function cleanTicketNote(value: unknown): string | null {
  const text = String(value ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  return text ? text.slice(0, NOTE_MAX) : null
}

/** A ticket a teammate raises from a chat needs a short line saying what it is about. */
export function cleanTicketSubject(value: unknown): { subject: string } | { error: string } {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (text.length < 3) return { error: 'Write what the customer needs, in a few words.' }
  return { subject: text.length > 120 ? `${text.slice(0, 117)}...` : text }
}

/** A customer waiting longer than this for the team's first reply shows in red. */
export const LATE_AFTER_MS = 60 * 60 * 1000

/** "just now", "5 min", "3 h", "1 day", "4 days". */
export function shortAgo(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'}`
}

const since = (label: string, ms: number) => {
  const ago = shortAgo(ms)
  return ago === 'just now' ? `${label} just now` : `${label} ${ago} ago`
}

interface TimedTicket {
  status?: string | null
  created_at?: string | null
  updated_at?: string | null
  first_reply_at?: string | null
  resolved_at?: string | null
}

/**
 * The time line on a ticket: "Waiting 25 min" (no reply from the team yet; red once it is over an hour),
 * "Replied 2 h ago", or "Solved 1 day ago".
 */
export function ticketTiming(ticket: TimedTicket, now = Date.now()): { text: string; late: boolean } {
  const at = (value: string | null | undefined) => (value ? Date.parse(value) : NaN)
  if (readTicketStatus(ticket.status) === 'resolved') {
    const done = at(ticket.resolved_at) || at(ticket.updated_at) || at(ticket.created_at)
    return { text: Number.isFinite(done) ? since('Solved', now - done) : 'Solved', late: false }
  }
  const replied = at(ticket.first_reply_at)
  if (Number.isFinite(replied)) return { text: since('Replied', now - replied), late: false }
  const made = at(ticket.created_at)
  if (!Number.isFinite(made)) return { text: 'Waiting for a reply', late: false }
  const wait = now - made
  const ago = shortAgo(wait)
  return { text: ago === 'just now' ? 'Waiting, just came in' : `Waiting ${ago}`, late: wait > LATE_AFTER_MS }
}

/** WhatsApp or Instagram: the ticket's own channel, else an Instagram contact ("ig:<id>"). */
export function ticketChannel(ticket: { channel?: string | null; contacts?: { phone_number?: string | null } | null }): 'whatsapp' | 'instagram' {
  if (ticket.channel === 'instagram') return 'instagram'
  return String(ticket.contacts?.phone_number || '').startsWith('ig:') ? 'instagram' : 'whatsapp'
}

/** The customer's name, else their number, else a plain word. */
export function ticketCustomer(contact: { first_name?: string | null; last_name?: string | null; phone_number?: string | null } | null | undefined): string {
  const name = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim()
  if (name) return name
  const phone = String(contact?.phone_number || '')
  if (phone.startsWith('ig:')) return 'Instagram customer'
  const digits = phone.replace(/\D/g, '')
  return digits ? `+${digits}` : 'A customer'
}

/** After solving one, the next ticket to look at: the one below it, else the one above, else none. */
export function nextTicketId(ids: string[], currentId: string): string | null {
  const i = ids.indexOf(currentId)
  if (i < 0) return ids[0] || null
  return ids[i + 1] || ids[i - 1] || null
}

/** Anyone who can change tickets may take one nobody has; giving one to someone else is for managers. */
export function canTake(ticket: { status?: string | null; assigned_to?: string | null }, userId: string | null | undefined): boolean {
  return Boolean(userId) && readTicketStatus(ticket.status) === 'open' && !ticket.assigned_to
}

/**
 * The chat was given to someone else: its open ticket follows when nobody had it or the old chat owner had it.
 * A ticket a manager gave to someone in particular stays with them.
 */
export function ticketFollowsChat(ticketAssignee: string | null | undefined, chatOwnerBefore: string | null | undefined): boolean {
  return !ticketAssignee || ticketAssignee === chatOwnerBefore
}
