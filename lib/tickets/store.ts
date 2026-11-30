/**
 * Tickets on the server (owner, 30 Nov 2026: "improve the tickets flow"): the columns, raising a ticket from a chat,
 * and a ticket following its chat when the chat is given to someone else.
 *
 * Lock 724519046, migration 20261219_tickets_flow.sql: who solved a ticket and the note they left, the hand-off
 * columns again (so one set-up gives a ticket every column), and the old AI assistant's "active" / "closed" words
 * turned into "open" / "resolved" (those tickets never showed on the Tickets page).
 */

import { createAutoSetup, isMissingSchemaError, runMigrationSql } from '../schema-setup'
import { ticketFollowsChat, type TicketPriority } from './rules'

/** supabase/migrations/20261219_tickets_flow.sql word for word. */
export const TICKETS_SQL = `-- Tickets (owner, 30 Nov 2026: "improve the tickets flow"): who solved a ticket and what they did.
-- Safe to run more than once.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS summary TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS channel TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS ai_paused BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS first_reply_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved_by UUID;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolution_note TEXT;

-- The old AI assistant wrote "active" and "closed"; every screen lists "open" and "resolved"
UPDATE tickets SET status = 'open' WHERE status = 'active';
UPDATE tickets SET status = 'resolved' WHERE status = 'closed';

CREATE INDEX IF NOT EXISTS idx_tickets_conversation_status ON tickets(conversation_id, status);
CREATE INDEX IF NOT EXISTS idx_tickets_org_status_created ON tickets(organization_id, status, created_at DESC);

NOTIFY pgrst, 'reload schema';
`

export const TICKETS_LOCK = 724519046
export const ticketsSetup = createAutoSetup('Tickets', (connectionString) => runMigrationSql(connectionString, TICKETS_SQL, TICKETS_LOCK))

const TICKETS_SCHEMA = /reason|summary|priority|channel|ai_paused|first_reply_at|resolved_at|resolved_by|resolution_note/

export function isMissingTicketsSchema(error: any): boolean {
  return Boolean(error) && isMissingSchemaError(error, TICKETS_SCHEMA)
}

/** Run a step; when a ticket column is missing, set the columns up once and try again. */
export async function withTicketsSchema(step: () => PromiseLike<any>, setup: { ensure: () => Promise<boolean> } = ticketsSetup): Promise<any> {
  const first = await step()
  if (!isMissingTicketsSchema(first.error)) return first
  if (!(await setup.ensure())) return first
  let result = await step()
  for (let attempt = 1; attempt < 4 && isMissingTicketsSchema(result.error); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
    result = await step()
  }
  return result
}

export const TICKET_BASE = 'id, organization_id, subject, status, created_at, updated_at, conversation_id, contact_id, assigned_to'
export const TICKET_HANDOFF = 'reason, summary, priority, channel, ai_paused, first_reply_at, resolved_at'
export const TICKET_FLOW = 'resolved_by, resolution_note'

/** Which ticket columns this database has: all, the hand-off ones (older), or only the first ones (oldest). */
export async function ticketExtras(db: any, organizationId: string, setup: { ensure: () => Promise<boolean> } = ticketsSetup): Promise<string> {
  const full = `${TICKET_HANDOFF}, ${TICKET_FLOW}`
  const first = await withTicketsSchema(() => db.from('tickets').select(`id, ${full}`).eq('organization_id', organizationId).limit(1), setup)
  if (!first.error) return full
  const handoff = await db.from('tickets').select(`id, ${TICKET_HANDOFF}`).eq('organization_id', organizationId).limit(1)
  return handoff.error ? '' : TICKET_HANDOFF
}

/** Write a ticket change; columns the database does not have yet are left out rather than failing the change. */
export async function updateTicket(db: any, ticketId: string, change: Record<string, unknown>, setup: { ensure: () => Promise<boolean> } = ticketsSetup) {
  const run = (values: Record<string, unknown>) => db.from('tickets').update(values).eq('id', ticketId).select().single()
  let result = await withTicketsSchema(() => run(change), setup)
  if (isMissingTicketsSchema(result.error)) {
    const plain: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(change)) if (!TICKETS_SCHEMA.test(key)) plain[key] = value
    result = await run(plain)
  }
  return result
}

export interface RaiseTicketInput {
  organizationId: string
  conversationId: string
  subject: string
  priority: TicketPriority
  /** Who gets it; null = the chat's owner, else nobody (or the person raising it when they only see their own) */
  assignedTo: string | null
  byUserId: string
  /** The person raising it sees only their own chats: when the chat has no owner, they keep the ticket */
  keepIfNoOwner: boolean
}

/**
 * A teammate raises a ticket from a chat ("this customer needs the service team"). One open ticket per chat: when
 * one is open already, that one comes back (`existing`).
 */
export async function raiseTicket(db: any, input: RaiseTicketInput): Promise<{ ticket?: any; existing?: boolean; error?: string; status?: number }> {
  const { data: chat } = await db.from('conversations').select('*').eq('id', input.conversationId).eq('organization_id', input.organizationId).maybeSingle()
  if (!chat) return { error: 'That chat is not there any more.', status: 404 }
  if (!chat.contact_id) return { error: 'This chat has no customer to raise a ticket for.', status: 400 }
  const { data: open } = await db.from('tickets').select('*').eq('conversation_id', chat.id).eq('status', 'open').limit(1)
  if (open?.length) return { ticket: open[0], existing: true }

  const assignedTo = input.assignedTo || chat.assigned_to || (input.keepIfNoOwner ? input.byUserId : null)
  const base = { organization_id: input.organizationId, conversation_id: chat.id, contact_id: chat.contact_id, subject: input.subject, status: 'open', assigned_to: assignedTo }
  const full = { ...base, reason: 'manual', priority: input.priority, channel: chat.channel === 'instagram' ? 'instagram' : 'whatsapp', ai_paused: false }
  let result = await withTicketsSchema(() => db.from('tickets').insert([full]).select().single())
  if (isMissingTicketsSchema(result.error)) result = await db.from('tickets').insert([base]).select().single()
  if (result.error || !result.data) return { error: 'The ticket could not be saved. Try again.', status: 500 }

  // A pop-up for the person who got it (not when they raised it for themselves)
  if (assignedTo && assignedTo !== input.byUserId) {
    try {
      const { sendPush } = await import('../push')
      await sendPush(db, { organizationId: input.organizationId, userIds: [assignedTo] }, { kind: 'ticket', title: 'Ticket given to you', body: input.subject, open: 'tickets', tag: `ticket:${result.data.id}` })
    } catch {}
  }
  return { ticket: result.data, existing: false }
}

/** The chat's owner, for a ticket made by the AI or a flow (so someone who only sees their own chats sees it). */
export async function chatOwner(db: any, conversationId: string | null | undefined): Promise<string | null> {
  if (!conversationId) return null
  try {
    const { data } = await db.from('conversations').select('assigned_to').eq('id', conversationId).maybeSingle()
    return data?.assigned_to || null
  } catch {
    return null
  }
}

/** The chat was given to `after`: its open ticket follows when nobody had it or the old owner had it. Never throws. */
export async function ticketsFollowChat(db: any, organizationId: string, conversationId: string, before: string | null, after: string | null): Promise<number> {
  try {
    const { data: open } = await db.from('tickets').select('id, assigned_to').eq('organization_id', organizationId).eq('conversation_id', conversationId).eq('status', 'open')
    const moving = (open || []).filter((t: any) => t.assigned_to !== after && ticketFollowsChat(t.assigned_to, before))
    for (const t of moving) await db.from('tickets').update({ assigned_to: after, updated_at: new Date().toISOString() }).eq('id', t.id)
    return moving.length
  } catch {
    return 0
  }
}
