/**
 * Sales Pipeline extras, the database side: products on a deal, quotes, and tasks (rules in extras-rules.ts).
 * The tables set themselves up the first time they are needed (lock 724519048,
 * supabase/migrations/20261221_pipeline_products_tasks.sql word for word).
 */

import { randomBytes } from 'crypto'
import { createAutoSetup, isMissingSchemaError, runMigrationSql } from '../schema-setup'
import { readInvoiceSettings } from '../commerce/invoice'
import { isSafeLogoUrl } from '../salon/logo'
import { formatIstDay, formatIstTime, istDate } from '../salon/spoken'
import { sendPush } from '../push'
import { formatMoney } from './rules'
import { logActivity, withContacts, type PipelineActor } from './store'
import { itemTotals, itemsSummary, quoteNumber, quoteState, TASK_KIND_LABEL, type DealItem, type QuoteStatus, type TaskInput, type TaskKind } from './extras-rules'

export const PIPELINE_EXTRAS_SQL = `-- Sales Pipeline extras (owner, 30 Nov 2026): products on a deal, quotes the customer accepts from a link, and tasks.
-- Safe to run more than once. The app runs it on its own when these are first needed.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS prices_include_gst BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS lead_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 1,
  price NUMERIC(14,2) NOT NULL DEFAULT 0,
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  product_id UUID,
  source TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_items_lead ON lead_items(lead_id, position);

CREATE TABLE IF NOT EXISTS lead_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  number TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'sent',
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  valid_until DATE,
  note TEXT,
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  viewed_at TIMESTAMPTZ,
  answered_at TIMESTAMPTZ,
  answer_note TEXT,
  UNIQUE (organization_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_lead_quotes_lead ON lead_quotes(lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lead_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'todo',
  due_at TIMESTAMPTZ,
  assigned_to UUID,
  created_by UUID,
  done_at TIMESTAMPTZ,
  done_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_tasks_open ON lead_tasks(organization_id, assigned_to, due_at) WHERE done_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_lead_tasks_lead ON lead_tasks(lead_id);

-- Only the server reads them (no policies: the public keys see nothing)
ALTER TABLE lead_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_tasks ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
`

export const PIPELINE_EXTRAS_LOCK = 724519048
export const extrasSetup = createAutoSetup('Pipeline products and tasks', (connectionString) => runMigrationSql(connectionString, PIPELINE_EXTRAS_SQL, PIPELINE_EXTRAS_LOCK))

const MISSING = /lead_items|lead_quotes|lead_tasks|prices_include_gst/
export const isMissingExtras = (error: any) => isMissingSchemaError(error, MISSING)

/** Run a database step; if the tables are missing, set them up and try again. */
export async function withExtrasSchema(step: () => PromiseLike<any>, setup: { ensure: () => Promise<boolean> } = extrasSetup): Promise<any> {
  const first = await step()
  if (!isMissingExtras(first.error)) return first
  if (!(await setup.ensure())) return first
  let result = await step()
  for (let attempt = 1; attempt < 4 && isMissingExtras(result.error); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
    result = await step()
  }
  return result
}

const failed = (result: any, what: string) => {
  if (!result.error) return
  throw new Error(isMissingExtras(result.error) ? `${what} could not be saved yet. Please try again in a minute.` : result.error.message)
}

// ── Products on a deal ──────────────────────────────────────────────────────

export type SavedItem = DealItem & { id: string; position: number }

const toItem = (row: any): SavedItem => ({
  id: row.id, position: Number(row.position) || 0, name: String(row.name || ''), quantity: Number(row.quantity) || 1, price: Number(row.price) || 0,
  discount_percent: Number(row.discount_percent) || 0, gst_rate: Number(row.gst_rate) || 0, product_id: row.product_id || null, source: row.source || null,
})

/** A deal's lines. Before the tables exist there are none (nothing is set up just to read). */
export async function loadItems(db: any, organizationId: string, leadId: string): Promise<SavedItem[]> {
  const { data, error } = await db.from('lead_items').select('*').eq('organization_id', organizationId).eq('lead_id', leadId).order('position')
  if (error) {
    if (isMissingExtras(error)) return []
    throw new Error(error.message)
  }
  return (data || []).map(toItem)
}

export const pricesIncludeGst = (lead: any) => lead?.prices_include_gst !== false

/**
 * Replace a deal's lines. The new lines are saved first and the old ones removed after, so a failed save never leaves
 * the deal empty. `setValue`: the deal's value becomes the lines' total (when there are lines).
 */
export async function saveItems(actor: PipelineActor, lead: any, items: DealItem[], options: { pricesIncludeGst: boolean; setValue: boolean; currency: string }) {
  const { db, organizationId } = actor
  const before = await loadItems(db, organizationId, lead.id)
  let saved: SavedItem[] = []
  if (items.length) {
    const rows = items.map((item, position) => ({ organization_id: organizationId, lead_id: lead.id, position, ...item }))
    const result = await withExtrasSchema(() => db.from('lead_items').insert(rows).select('*'))
    failed(result, 'The products')
    saved = (result.data || []).map(toItem).sort((a: SavedItem, b: SavedItem) => a.position - b.position)
  }
  if (before.length) {
    const removed = await db.from('lead_items').delete().eq('organization_id', organizationId).in('id', before.map((item) => item.id))
    if (removed.error) console.warn('[Pipeline] Old product lines not removed:', removed.error.message)
  }

  const totals = itemTotals(items, options.pricesIncludeGst)
  const change: Record<string, unknown> = { prices_include_gst: options.pricesIncludeGst, updated_at: new Date().toISOString() }
  if (options.setValue && items.length) change.value = totals.total
  const updated = await withExtrasSchema(() => db.from('leads').update(change).eq('organization_id', organizationId).eq('id', lead.id).select('*').maybeSingle())
  failed(updated, 'The deal')
  await logActivity(actor, lead.id, 'products', items.length
    ? `Products: ${itemsSummary(items)} · ${formatMoney(totals.total, options.currency)}${options.pricesIncludeGst ? '' : ' with GST'}`
    : 'Products removed')
  return { items: saved, totals, lead: updated.data || { ...lead, ...change } }
}

// ── Catalog: what can be added to a deal ────────────────────────────────────

export interface CatalogPick { id: string; name: string; price: number; gst_rate: number; source: 'product' | 'service'; category: string | null; image: string | null }

/** Shop products and Front Desk services (switched on), matching the words typed. */
export async function catalogFor(db: any, organizationId: string, q: string, limit = 40): Promise<CatalogPick[]> {
  const words = q.replace(/[%_,()]/g, ' ').trim().slice(0, 60)
  let products = db.from('commerce_products').select('*').eq('organization_id', organizationId).order('name').limit(limit)
  let services = db.from('salon_services').select('*').eq('organization_id', organizationId).eq('active', true).order('name').limit(limit)
  if (words) { products = products.ilike('name', `%${words}%`); services = services.ilike('name', `%${words}%`) }
  const [p, s] = await Promise.all([products, services])
  const picks: CatalogPick[] = []
  for (const row of p.data || []) {
    if (row.is_available === false) continue
    const rate = Number(row.gst_rate)
    picks.push({ id: row.id, name: String(row.name || ''), price: Number(row.price) || 0, gst_rate: Number.isFinite(rate) ? rate : 0, source: 'product', category: row.category || null, image: typeof row.image_url === 'string' && row.image_url.startsWith('https://') ? row.image_url : null })
  }
  for (const row of s.data || []) {
    if (row.billable === false) continue
    const rate = Number(row.tax_rate)
    picks.push({ id: row.id, name: String(row.name || ''), price: Number(row.price) || 0, gst_rate: Number.isFinite(rate) ? rate : 0, source: 'service', category: row.category || null, image: null })
  }
  return picks.slice(0, limit * 2)
}

// ── Quotes ──────────────────────────────────────────────────────────────────

export interface QuoteSnapshot {
  business: { name: string; legalName: string | null; address: string | null; phone: string | null; email: string | null; gstin: string | null; logo: string | null }
  customer: { name: string | null; phone: string | null; company: string | null; email: string | null }
  title: string | null
  lines: (DealItem & { taxable: number; gst: number; total: number; discount: number; gross: number })[]
  totals: { subtotal: number; discount: number; taxable: number; gst: number; total: number; gstByRate: { rate: number; taxable: number; gst: number }[] }
  pricesIncludeGst: boolean
  currency: string
  note: string | null
  validUntil: string | null
}

const QUOTE_COLUMNS = 'id, lead_id, number, token, status, total, valid_until, note, created_at, viewed_at, answered_at, answer_note'

/** The business as the quote shows it: Front Desk details, the shop's GST details, then the workspace's own. */
async function businessFor(db: any, organization: any): Promise<QuoteSnapshot['business']> {
  const { data: desk } = await db.from('salon_settings').select('*').eq('organization_id', organization.id).maybeSingle()
  const shop = readInvoiceSettings(organization.shop_invoice)
  const text = (...values: unknown[]) => values.map((v) => String(v ?? '').trim()).find(Boolean) || null
  return {
    name: text(desk?.business_name, organization.name) || 'Quote',
    legalName: text(shop.legalName),
    address: text(shop.address, desk?.address, organization.contact_address),
    phone: text(desk?.phone, organization.contact_phone, organization.whatsapp_default_phone),
    email: text(desk?.email, organization.contact_email),
    gstin: text(shop.gstin, desk?.gstin),
    logo: isSafeLogoUrl(desk?.logo_url) ? desk.logo_url : null,
  }
}

/** A long random link code. */
export const newQuoteToken = () => randomBytes(18).toString('base64url')

/** Make a numbered quote from the deal's lines as they are now. */
export async function createQuote(actor: PipelineActor, lead: any, input: { validUntil: string; note: string | null }, context: { organization: any; currency: string }) {
  const { db, organizationId } = actor
  const items = await loadItems(db, organizationId, lead.id)
  if (!items.length) return { error: 'Add products or services to the deal first.' }
  const includeGst = pricesIncludeGst(lead)
  const totals = itemTotals(items, includeGst)
  const { data: contact } = lead.contact_id ? await db.from('contacts').select('*').eq('organization_id', organizationId).eq('id', lead.contact_id).maybeSingle() : { data: null }
  const customerName = contact ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.company || null : null
  const snapshot: QuoteSnapshot = {
    business: await businessFor(db, context.organization),
    customer: { name: customerName, phone: contact?.phone_number || contact?.whatsapp_number || null, company: contact?.company || null, email: contact?.email || null },
    title: lead.title || null,
    lines: items.map(({ id: _id, position: _position, ...item }, i) => ({ ...item, ...totals.lines[i] })),
    totals: { subtotal: totals.subtotal, discount: totals.discount, taxable: totals.taxable, gst: totals.gst, total: totals.total, gstByRate: totals.gstByRate },
    pricesIncludeGst: includeGst,
    currency: context.currency,
    note: input.note,
    validUntil: input.validUntil,
  }

  // Numbers go up per workspace; two people making a quote at once: the second takes the next number
  for (let attempt = 0; attempt < 5; attempt++) {
    const last = await withExtrasSchema(() => db.from('lead_quotes').select('seq').eq('organization_id', organizationId).order('seq', { ascending: false }).limit(1))
    failed(last, 'The quote')
    const seq = (Number(last.data?.[0]?.seq) || 0) + 1 + attempt
    const result = await db.from('lead_quotes').insert({
      organization_id: organizationId, lead_id: lead.id, seq, number: quoteNumber(seq), token: newQuoteToken(), status: 'sent',
      total: totals.total, valid_until: input.validUntil, note: input.note, snapshot, created_by: actor.userId,
    }).select(QUOTE_COLUMNS).maybeSingle()
    if (result.error?.code === '23505') continue
    failed(result, 'The quote')
    await logActivity(actor, lead.id, 'quote', `Quote ${result.data.number} made: ${formatMoney(totals.total, context.currency)}`)
    return { quote: { ...result.data, business: snapshot.business.name } }
  }
  return { error: 'The quote could not be numbered. Please try again.' }
}

export async function listQuotes(db: any, organizationId: string, leadId: string) {
  const { data, error } = await db.from('lead_quotes').select(`${QUOTE_COLUMNS}, snapshot`).eq('organization_id', organizationId).eq('lead_id', leadId).order('created_at', { ascending: false }).limit(50)
  if (error) {
    if (isMissingExtras(error)) return []
    throw new Error(error.message)
  }
  // The screens need the business's name (for the WhatsApp message), not the whole copy
  return (data || []).map(({ snapshot, ...quote }: any) => ({ ...quote, business: snapshot?.business?.name || null }))
}

/** Stop a quote the customer has not answered (prices changed, made by mistake). */
export async function cancelQuote(actor: PipelineActor, quoteId: string) {
  const { db, organizationId } = actor
  const { data, error } = await db.from('lead_quotes').update({ status: 'cancelled' }).eq('organization_id', organizationId).eq('id', quoteId).eq('status', 'sent').select(QUOTE_COLUMNS).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return { error: 'This quote was already answered or cancelled.' }
  await logActivity(actor, data.lead_id, 'quote', `Quote ${data.number} cancelled`)
  return { quote: data }
}

/** A quote by its link code, for the customer's page. */
export async function quoteByToken(db: any, token: string) {
  const { data, error } = await db.from('lead_quotes').select('*').eq('token', token).maybeSingle()
  if (error) return null
  return data || null
}

const historyLine = (db: any, quote: any, content: string) =>
  db.from('lead_activities').insert({ organization_id: quote.organization_id, lead_id: quote.lead_id, user_id: null, activity_type: 'quote', content })

/** The first time the customer opens the quote, the deal's history says so. */
export async function markQuoteViewed(db: any, quote: any, now = Date.now()) {
  if (quote.viewed_at || quote.status !== 'sent') return
  const { data } = await db.from('lead_quotes').update({ viewed_at: new Date(now).toISOString() }).eq('id', quote.id).is('viewed_at', null).select('id').maybeSingle()
  if (data) await historyLine(db, quote, `The customer opened quote ${quote.number}`).then(() => null, () => null)
}

/** The customer accepts or declines. Once only, and not after the quote's date. */
export async function answerQuote(db: any, quote: any, answer: 'accepted' | 'declined', note: string | null, now = Date.now()): Promise<{ status: QuoteStatus } | { error: string }> {
  const state = quoteState(quote, now)
  if (state === 'expired') return { error: 'This quote has expired. Please ask for a new one.' }
  if (state !== 'sent') return { error: state === 'cancelled' ? 'This quote was withdrawn. Please ask for a new one.' : `You already ${state} this quote.` }
  const at = new Date(now).toISOString()
  const { data, error } = await db.from('lead_quotes').update({ status: answer, answered_at: at, answer_note: note }).eq('id', quote.id).eq('status', 'sent').select('id').maybeSingle()
  if (error) return { error: 'Your answer could not be saved. Please try again.' }
  if (!data) return { error: 'This quote was already answered.' }

  const snapshot = (quote.snapshot || {}) as Partial<QuoteSnapshot>
  const who = snapshot.customer?.name || 'The customer'
  const total = formatMoney(quote.total, snapshot.currency || 'INR')
  await historyLine(db, quote, `${who} ${answer} quote ${quote.number} (${total})${note ? `: "${note}"` : ''}`).then(() => null, () => null)
  const { data: lead } = await db.from('leads').select('id, assigned_to').eq('id', quote.lead_id).maybeSingle()
  await db.from('leads').update({ last_activity_at: at }).eq('id', quote.lead_id).then(() => null, () => null)
  await sendPush(db, { organizationId: quote.organization_id, ...(lead?.assigned_to ? { userIds: [lead.assigned_to] } : {}) }, {
    kind: 'deal', title: answer === 'accepted' ? `Quote ${quote.number} accepted` : `Quote ${quote.number} declined`,
    body: `${who} · ${total}${note ? ` · ${note}` : ''}`, open: 'deals', tag: `quote:${quote.id}`,
  }).catch(() => 0)
  return { status: answer }
}

// ── Tasks ───────────────────────────────────────────────────────────────────

const TASK_COLUMNS = 'id, lead_id, title, kind, due_at, assigned_to, created_by, done_at, done_by, created_at'

/** "Call · due Tue 2 Dec, 10:30 am" for the deal's history. */
export function taskLine(task: { title: string; kind?: string | null; due_at?: string | null }, now = Date.now()) {
  const kind = TASK_KIND_LABEL[(task.kind || 'todo') as TaskKind] || 'To do'
  const due = task.due_at ? ` · due ${formatIstDay(istDate(task.due_at), istDate(now))}, ${formatIstTime(task.due_at)}` : ''
  return `${kind}: ${task.title}${due}`
}

/** Someone in this workspace who may be given work. */
async function teammate(db: any, organizationId: string, userId: string) {
  const { data } = await db.from('users').select('id').eq('organization_id', organizationId).eq('id', userId).maybeSingle()
  return Boolean(data)
}

export interface TaskList { tasks: any[] }

/**
 * Tasks with their deal and customer. A deal's own tasks (the caller checked the deal), or the to-do list: people who see
 * every deal get every task (or one person's), others their own.
 */
export async function listTasks(actor: PipelineActor, options: { leadId?: string; status?: 'open' | 'done'; who?: string | null; limit?: number }) {
  const { db, organizationId } = actor
  let query = db.from('lead_tasks').select(TASK_COLUMNS).eq('organization_id', organizationId)
  if (options.leadId) query = query.eq('lead_id', options.leadId)
  else if (!actor.seeAll || options.who === 'mine') query = query.eq('assigned_to', actor.userId)
  else if (options.who && options.who !== 'all') query = query.eq('assigned_to', options.who)
  query = options.status === 'done'
    ? query.not('done_at', 'is', null).order('done_at', { ascending: false })
    : options.status === 'open' ? query.is('done_at', null).order('due_at', { ascending: true }) : query.order('created_at', { ascending: false })
  const { data, error } = await query.limit(Math.min(Math.max(options.limit || 200, 1), 500))
  if (error) {
    if (isMissingExtras(error)) return []
    throw new Error(error.message)
  }
  const tasks = data || []
  // Open tasks with a time first (soonest first), then the ones with no time
  if (options.status === 'open') tasks.sort((a: any, b: any) => (a.due_at ? 0 : 1) - (b.due_at ? 0 : 1) || String(a.due_at || '').localeCompare(String(b.due_at || '')))
  const ids = [...new Set(tasks.map((t: any) => t.lead_id))]
  if (!ids.length) return []
  const { data: leads } = await db.from('leads').select('id, title, status, contact_id, assigned_to').eq('organization_id', organizationId).in('id', ids)
  const withPeople = await withContacts(db, organizationId, leads || [])
  const byId = new Map(withPeople.map((lead: any) => [lead.id, lead]))
  return tasks.map((task: any) => {
    const lead: any = byId.get(task.lead_id)
    return { ...task, deal: lead ? { id: lead.id, title: lead.title || null, status: lead.status, contact: lead.contact } : null }
  })
}

export async function findTask(actor: PipelineActor, id: string) {
  const { data } = await actor.db.from('lead_tasks').select(TASK_COLUMNS).eq('organization_id', actor.organizationId).eq('id', id).maybeSingle()
  return data || null
}

/** Who may change a task: managers, whoever it is for, and whoever made it. */
export const mayChangeTask = (actor: PipelineActor, task: any) => actor.canAssign || task.assigned_to === actor.userId || task.created_by === actor.userId

/** Who a task goes to: managers pick anyone in the team, others give it to themselves. */
async function taskOwner(actor: PipelineActor, wanted: string | null | undefined, fallback: string | null) {
  if (wanted === undefined) return { id: fallback }
  if (!actor.canAssign) return wanted === actor.userId || wanted === fallback ? { id: wanted } : { error: 'Only a manager can give a task to someone else.' }
  if (wanted === null) return { id: null }
  return (await teammate(actor.db, actor.organizationId, wanted)) ? { id: wanted } : { error: 'That person is not in this workspace.' }
}

export async function createTask(actor: PipelineActor, lead: any, input: Partial<TaskInput>) {
  const owner = await taskOwner(actor, input.assigned_to, actor.userId)
  if ('error' in owner) return { error: owner.error, field: 'assigned_to' }
  const result = await withExtrasSchema(() => actor.db.from('lead_tasks').insert({
    organization_id: actor.organizationId, lead_id: lead.id, title: input.title, kind: input.kind || 'todo', due_at: input.due_at ?? null,
    assigned_to: owner.id, created_by: actor.userId,
  }).select(TASK_COLUMNS).maybeSingle())
  failed(result, 'The task')
  await logActivity(actor, lead.id, 'task', `New task · ${taskLine(result.data)}`)
  return { task: result.data }
}

export async function updateTask(actor: PipelineActor, task: any, change: Partial<TaskInput> & { done?: boolean }) {
  if (!mayChangeTask(actor, task)) return { error: 'Only the person it is for, or a manager, can change this task.' }
  const values: Record<string, unknown> = {}
  if (change.title !== undefined) values.title = change.title
  if (change.kind !== undefined) values.kind = change.kind
  if (change.due_at !== undefined) values.due_at = change.due_at
  if (change.assigned_to !== undefined) {
    const owner = await taskOwner(actor, change.assigned_to, task.assigned_to)
    if ('error' in owner) return { error: owner.error, field: 'assigned_to' }
    values.assigned_to = owner.id
  }
  if (change.done !== undefined) {
    values.done_at = change.done ? new Date().toISOString() : null
    values.done_by = change.done ? actor.userId : null
  }
  if (!Object.keys(values).length) return { task }
  const { data, error } = await actor.db.from('lead_tasks').update(values).eq('organization_id', actor.organizationId).eq('id', task.id).select(TASK_COLUMNS).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return { error: 'This task was removed.' }
  if (change.done === true && !task.done_at) await logActivity(actor, task.lead_id, 'task', `Done · ${taskLine(data)}`)
  else if (change.done === false && task.done_at) await logActivity(actor, task.lead_id, 'task', `Not done yet · ${data.title}`)
  return { task: data }
}

export async function deleteTask(actor: PipelineActor, task: any) {
  if (!mayChangeTask(actor, task)) return { error: 'Only the person it is for, or a manager, can remove this task.' }
  const { error } = await actor.db.from('lead_tasks').delete().eq('organization_id', actor.organizationId).eq('id', task.id)
  if (error) throw new Error(error.message)
  return { ok: true }
}

/** My open tasks whose time came in the last 15 minutes (the minute-by-minute pop-up). */
export async function myDueTasks(actor: PipelineActor, now = Date.now()) {
  const { data, error } = await actor.db.from('lead_tasks').select(TASK_COLUMNS).eq('organization_id', actor.organizationId).eq('assigned_to', actor.userId)
    .is('done_at', null).gte('due_at', new Date(now - 15 * 60_000).toISOString()).lte('due_at', new Date(now + 60_000).toISOString()).order('due_at').limit(5)
  if (error) return []
  if (!data?.length) return []
  const { data: leads } = await actor.db.from('leads').select('id, title, contact_id').eq('organization_id', actor.organizationId).in('id', data.map((t: any) => t.lead_id))
  const withPeople = await withContacts(actor.db, actor.organizationId, leads || [])
  const byId = new Map(withPeople.map((lead: any) => [lead.id, lead]))
  return data.map((task: any) => {
    const lead: any = byId.get(task.lead_id)
    return { ...task, deal: lead ? { id: lead.id, title: lead.title || null, contact: lead.contact } : null }
  })
}

/** Open tasks due today or before, for the Follow-ups badge. */
export async function dueTaskCount(actor: PipelineActor, endOfToday: string) {
  let query = actor.db.from('lead_tasks').select('id', { count: 'exact', head: true }).eq('organization_id', actor.organizationId).is('done_at', null).lte('due_at', endOfToday)
  if (!actor.seeAll) query = query.eq('assigned_to', actor.userId)
  const { count, error } = await query
  return error ? 0 : count || 0
}
