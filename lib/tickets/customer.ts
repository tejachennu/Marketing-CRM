/**
 * What the business knows about a ticket's customer, from whichever business app is in use (owner, 1 Dec 2026: "tickets
 * for all 3 common, build it in the mobile app"): Front Desk → their next booking and last bill; E-commerce → their
 * latest order; Sales Pipeline → their open deal. Only the connectors in use are read; a failed read leaves that part
 * out, so a ticket always opens. Someone who sees only their own deals is not shown another person's deal.
 */

import { billingLimits, getBilling } from '../billing'
import { CONNECTORS, isConnectorOn, type ConnectorKey } from '../connectors'
import { activeConnectors } from '../plans'
import { canSeeAllLeads, type RoleSubject } from '../rbac'
import { isConsularHelpdesk } from '../workspace-modules'

export interface TicketCustomer {
  /** The business apps in use: what the screen can show */
  connectors: ConnectorKey[]
  booking: { id: string; startsAt: string; status: string; services: string[] } | null
  bill: { id: string; number: string; total: number; status: string; createdAt: string; token: string | null } | null
  order: { id: string; number: string; status: string; paymentStatus: string | null; total: number; createdAt: string } | null
  deal: { id: string; title: string; value: number | null; stage: string | null; followUpAt: string | null } | null
}

/** Bookings that still matter: not cancelled, no-show or finished. */
const DONE_BOOKING = new Set(['cancelled', 'canceled', 'no_show', 'completed', 'billed', 'expired', 'awaiting_payment'])

/** The customer's next booking from a list sorted by start time: the first one still to happen (or under way). */
export function nextBooking(rows: any[], now = Date.now()): TicketCustomer['booking'] {
  for (const row of rows || []) {
    const at = Date.parse(row?.starts_at)
    if (!Number.isFinite(at) || at < now - 2 * 3600_000) continue
    if (DONE_BOOKING.has(String(row?.status || '').toLowerCase())) continue
    return { id: String(row.id), startsAt: new Date(at).toISOString(), status: String(row.status || 'booked'), services: serviceNames(row.services) }
  }
  return null
}

/** Service names from a booking's `services` list (objects with a name, or plain names). */
export function serviceNames(services: unknown): string[] {
  if (!Array.isArray(services)) return []
  return services.map((s: any) => String(typeof s === 'string' ? s : s?.name || s?.service_name || '').trim()).filter(Boolean).slice(0, 5)
}

/** The last 10 digits of a phone number, or '' when there are too few to match on. */
export function phoneTail(phone: unknown): string {
  const digits = String(phone ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : ''
}

/** The business apps in use for this workspace: switched on and inside its plan (as the menu and the app show them). */
export async function connectorsInUse(db: any, organization: any): Promise<ConnectorKey[]> {
  const on = CONNECTORS.map((connector) => connector.key).filter((key) => isConnectorOn(organization, key))
  if (isConsularHelpdesk(organization)) return on.filter((key) => key === 'pipeline')
  const billing = await getBilling(db, organization.id).catch(() => null)
  return activeConnectors(billingLimits(billing), on)
}

/** Booking / bill rows of this customer: by their contact, or by their phone when the row has no contact. */
function byCustomer(query: any, contactId: string | null, tail: string) {
  if (contactId && tail) return query.or(`contact_id.eq.${contactId},customer_phone.ilike.*${tail}`)
  if (contactId) return query.eq('contact_id', contactId)
  return query.ilike('customer_phone', `%${tail}`)
}

/** Everything the ticket screen shows about the customer. `ticket` needs organization_id, contact_id and contacts.phone_number. */
export async function ticketCustomer(db: any, user: RoleSubject & { id?: string }, ticket: any, now = Date.now()): Promise<TicketCustomer> {
  const orgId = String(ticket.organization_id)
  const contactId: string | null = ticket.contact_id || null
  const tail = phoneTail(ticket.contacts?.phone_number)
  const { data: organization } = await db.from('organizations').select('*').eq('id', orgId).maybeSingle()
  const connectors = organization ? await connectorsInUse(db, organization).catch(() => [] as ConnectorKey[]) : []
  const result: TicketCustomer = { connectors, booking: null, bill: null, order: null, deal: null }
  if (!contactId && !tail) return result
  const quiet = async <T>(step: () => Promise<T>): Promise<T | null> => {
    try {
      return await step()
    } catch {
      return null
    }
  }

  await Promise.all([
    connectors.includes('salon') && quiet(async () => {
      const { data } = await byCustomer(db.from('salon_appointments').select('id, starts_at, status, services').eq('organization_id', orgId), contactId, tail)
        .gte('starts_at', new Date(now - 2 * 3600_000).toISOString()).order('starts_at', { ascending: true }).limit(10)
      result.booking = nextBooking(data || [], now)
    }),
    connectors.includes('salon') && quiet(async () => {
      const { data } = await byCustomer(db.from('salon_invoices').select('id, number, total, status, created_at, public_token').eq('organization_id', orgId), contactId, tail)
        .neq('status', 'void').order('created_at', { ascending: false }).limit(1)
      const bill = data?.[0]
      if (bill) result.bill = { id: String(bill.id), number: String(bill.number), total: Number(bill.total) || 0, status: String(bill.status), createdAt: String(bill.created_at), token: bill.public_token || null }
    }),
    connectors.includes('ecommerce') && contactId && quiet(async () => {
      const { data } = await db.from('commerce_orders').select('id, order_number, status, payment_status, total_amount, created_at')
        .eq('organization_id', orgId).eq('contact_id', contactId).order('created_at', { ascending: false }).limit(1)
      const order = data?.[0]
      if (order) result.order = { id: String(order.id), number: String(order.order_number || ''), status: String(order.status || ''), paymentStatus: order.payment_status || null, total: Number(order.total_amount) || 0, createdAt: String(order.created_at) }
    }),
    connectors.includes('pipeline') && contactId && quiet(async () => {
      const { data } = await db.from('leads').select('id, title, value, status, assigned_to, pipeline_stage_id, next_follow_up_at')
        .eq('organization_id', orgId).eq('contact_id', contactId).eq('status', 'active').order('updated_at', { ascending: false }).limit(5)
      // Someone who sees only their own deals sees only their own deal here too
      const deal = (data || []).find((d: any) => canSeeAllLeads(user) || d.assigned_to === user?.id)
      if (!deal) return
      let stage: string | null = null
      if (deal.pipeline_stage_id) {
        const { data: row } = await db.from('pipeline_stages').select('name').eq('organization_id', orgId).eq('id', deal.pipeline_stage_id).maybeSingle()
        stage = row?.name || null
      }
      result.deal = { id: String(deal.id), title: String(deal.title || 'Deal'), value: deal.value == null ? null : Number(deal.value), stage, followUpAt: deal.next_follow_up_at || null }
    }),
  ])
  return result
}
