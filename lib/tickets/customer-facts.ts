/**
 * The customer on a ticket, in words (browser-safe, no imports from the server): what `lib/tickets/customer.ts` sends
 * as `customer` on `GET /api/tickets?view=one`, turned into the lines the ticket panel shows: "Next booking ·
 * Tomorrow 4:30 pm", "Last bill · ₹1,180 · Not paid", "Latest order", "Open deal". The app does the same in
 * mobile/lib/data/tickets_logic.dart (`ticketFacts`).
 */

import { moneyText } from '../money'

export type TicketConnector = 'salon' | 'ecommerce' | 'pipeline'

export interface TicketCustomer {
  /** The business apps in use: what the screen can show */
  connectors: TicketConnector[]
  booking: { id: string; startsAt: string; status: string; services: string[] } | null
  bill: { id: string; number: string; total: number; status: string; createdAt: string; token: string | null } | null
  order: { id: string; number: string; status: string; paymentStatus: string | null; total: number; createdAt: string } | null
  deal: { id: string; title: string; value: number | null; stage: string | null; followUpAt: string | null } | null
}

export interface CustomerFact {
  kind: 'booking' | 'bill' | 'order' | 'deal'
  label: string
  title: string
  line: string
  /** Needs attention: a bill not paid, an order waiting for payment, a follow-up that has passed */
  alert: boolean
  /** Where a tap goes (the bill page, the deal, the orders) */
  href: string | null
}

const IST_MS = 330 * 60_000
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** India time as UTC fields (the same answer on any computer's clock zone). */
function ist(ms: number) {
  return new Date(ms + IST_MS)
}

function clock(d: Date) {
  const h = d.getUTCHours()
  const m = d.getUTCMinutes()
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** "28 Nov" in India time. */
export function istDayShort(iso: string | null | undefined): string {
  const at = Date.parse(String(iso || ''))
  if (!Number.isFinite(at)) return ''
  const d = ist(at)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

/** "Today 4:30 pm", "Tomorrow 10:30 am", "Yesterday 9:00 am", "Fri, 4 Dec 4:30 pm" (India time). */
export function istWhen(iso: string | null | undefined, now = Date.now()): string {
  const at = Date.parse(String(iso || ''))
  if (!Number.isFinite(at)) return ''
  const d = ist(at)
  const dayOf = (x: Date) => Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate())
  const days = Math.round((dayOf(d) - dayOf(ist(now))) / 86_400_000)
  const time = clock(d)
  if (days === 0) return `Today ${time}`
  if (days === 1) return `Tomorrow ${time}`
  if (days === -1) return `Yesterday ${time}`
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${time}`
}

const ORDER_WORDS: Record<string, string> = {
  cart_submitted: 'Cart received',
  awaiting_address: 'Waiting for the address',
  payment_pending: 'Waiting for payment',
  paid: 'Paid, to ship',
  cod_confirmed: 'Cash on delivery, to ship',
  shipped: 'Shipped',
  delivered: 'Delivered',
  canceled: 'Cancelled',
  cancelled: 'Cancelled',
}

function words(raw: string) {
  const text = raw.replace(/_/g, ' ').trim()
  return text ? text[0].toUpperCase() + text.slice(1) : ''
}

const joined = (...parts: Array<string | null | undefined>) => parts.map((p) => String(p || '').trim()).filter(Boolean).join(' · ')

/** The lines to show, in the order the business apps work: booking, bill, order, deal. */
export function customerFacts(customer: TicketCustomer | null | undefined, now = Date.now(), currency?: string): CustomerFact[] {
  if (!customer) return []
  const facts: CustomerFact[] = []
  const { booking, bill, order, deal } = customer
  if (booking) {
    facts.push({
      kind: 'booking', label: 'Next booking', title: istWhen(booking.startsAt, now),
      line: joined((booking.services || []).join(', '), booking.status === 'requested' ? 'Waiting for your OK' : ''),
      alert: false, href: null,
    })
  }
  if (bill) {
    const paid = bill.status === 'paid'
    facts.push({
      kind: 'bill', label: 'Last bill', title: joined(moneyText(bill.total, currency), paid ? 'Paid' : 'Not paid'),
      line: joined(bill.number, istDayShort(bill.createdAt)), alert: !paid, href: bill.token ? `/i/${bill.token}` : null,
    })
  }
  if (order) {
    facts.push({
      kind: 'order', label: 'Latest order', title: joined(moneyText(order.total, currency), ORDER_WORDS[order.status] || words(order.status)),
      line: joined(order.number, istDayShort(order.createdAt)),
      alert: order.status === 'payment_pending' || order.paymentStatus === 'failed', href: '/dashboard/commerce?tab=orders',
    })
  }
  if (deal) {
    const when = istWhen(deal.followUpAt, now)
    const follow = when ? `Follow-up ${/^(Today|Tomorrow|Yesterday) /.test(when) ? when[0].toLowerCase() + when.slice(1) : when}` : ''
    const passed = deal.followUpAt ? Date.parse(deal.followUpAt) < now - 3600_000 : false
    facts.push({
      kind: 'deal', label: 'Open deal', title: joined(deal.title || 'Deal', deal.value == null ? '' : moneyText(deal.value, currency)),
      line: joined(deal.stage, follow), alert: passed, href: `/dashboard/leads?deal=${encodeURIComponent(deal.id)}`,
    })
  }
  return facts
}

/** "No bookings or bills for this customer yet." for the apps in use. */
export function nothingYet(connectors: TicketConnector[] | null | undefined): string {
  const kinds = [
    connectors?.includes('salon') ? 'bookings or bills' : '',
    connectors?.includes('ecommerce') ? 'orders' : '',
    connectors?.includes('pipeline') ? 'open deals' : '',
  ].filter(Boolean)
  return kinds.length ? `No ${kinds.join(' or ')} for this customer yet.` : 'Nothing saved about this customer yet.'
}
