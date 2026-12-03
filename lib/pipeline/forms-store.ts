/**
 * Sales Pipeline forms, the database side (rules in forms-rules.ts): the forms a business builds, the forms sent from a
 * deal and their answers, publishing a form as a WhatsApp form, and sending it. The tables set themselves up the first
 * time they are needed (lock 724519052, supabase/migrations/20261225_pipeline_forms.sql word for word).
 */

import { randomBytes } from 'crypto'
import { createAutoSetup, isMissingSchemaError, runMigrationSql } from '../schema-setup'
import { getMetaCredentials, metaRequest, uploadNativeFlow, type MetaCredentials } from '../flows/meta-client'
import { compileMetaFlowJSON } from '../flows/meta-flows-spec'
import { sendPush } from '../push'
import { lastCustomerMessageAt, sendToCustomer, windowIsClosed } from '../salon/whatsapp'
import { allRows } from '../salon/rows'
import { parsePhoneNumber } from '../salon/spoken'
import { logActivity, type PipelineActor } from './store'
import {
  answersFromWhatsApp, answersSummary, asksForFile, fileFolder, fileProblem, FORM_BUTTON, storedFileName, formFlowToken, formHash, formMessage, formScreens, readFields, requestFromFlowToken,
  requestStatus, snapshotOf, type Answers, type FormInput, type FormSnapshot,
} from './forms-rules'

export const PIPELINE_FORMS_SQL = `-- Sales Pipeline forms (owner, 2 Dec 2026): forms a business builds once and sends from a deal, as a web link or a
-- WhatsApp form, with the customer's answers. Safe to run more than once. The app runs it on its own when first needed.
CREATE TABLE IF NOT EXISTS lead_forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  thanks TEXT NOT NULL DEFAULT '',
  stage_on_fill UUID,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  wa_flow_id TEXT,
  wa_hash TEXT,
  wa_status TEXT NOT NULL DEFAULT 'none',
  wa_error TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_forms_org ON lead_forms(organization_id, active, name);

CREATE TABLE IF NOT EXISTS lead_form_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  form_id UUID REFERENCES lead_forms(id) ON DELETE SET NULL,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  contact_id UUID,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'sent',
  channel TEXT NOT NULL DEFAULT 'link',
  form_name TEXT NOT NULL DEFAULT '',
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  wa_flow_id TEXT,
  sent_by UUID,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_at TIMESTAMPTZ,
  filled_at TIMESTAMPTZ,
  filled_via TEXT,
  answers JSONB
);
CREATE INDEX IF NOT EXISTS idx_lead_form_requests_lead ON lead_form_requests(lead_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_form_requests_org ON lead_form_requests(organization_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_form_requests_form ON lead_form_requests(form_id);

-- Only the server reads them (no policies: the public keys see nothing)
ALTER TABLE lead_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_form_requests ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
`

export const PIPELINE_FORMS_LOCK = 724519052
export const formsSetup = createAutoSetup('Pipeline forms', (connectionString) => runMigrationSql(connectionString, PIPELINE_FORMS_SQL, PIPELINE_FORMS_LOCK))

const MISSING = /lead_forms|lead_form_requests/
export const isMissingForms = (error: any) => isMissingSchemaError(error, MISSING)

/** Run a database step; if the tables are missing, set them up and try again. */
export async function withFormsSchema(step: () => PromiseLike<any>, setup: { ensure: () => Promise<boolean> } = formsSetup): Promise<any> {
  const first = await step()
  if (!isMissingForms(first.error)) return first
  if (!(await setup.ensure())) return first
  let result = await step()
  for (let attempt = 1; attempt < 4 && isMissingForms(result.error); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
    result = await step()
  }
  return result
}

const failed = (result: any, what: string) => {
  if (!result.error) return
  throw new Error(isMissingForms(result.error) ? `${what} could not be saved yet. Please try again in a minute.` : result.error.message)
}

// ── Forms ───────────────────────────────────────────────────────────────────

export type WhatsAppState = 'ready' | 'needs_publish' | 'failed' | 'off'

/** Whether the form can go as a WhatsApp form right now: published, and showing the questions as they are now. */
export function whatsAppState(form: any): WhatsAppState {
  // A form that asks for a file always goes as a link
  if (asksForFile(readFields(form.fields))) return 'off'
  if (form.wa_status === 'ready' && form.wa_flow_id && form.wa_hash === formHash({ name: form.name, intro: form.intro, fields: readFields(form.fields) })) return 'ready'
  if (form.wa_status === 'failed') return 'failed'
  return 'needs_publish'
}

export function formView(row: any, counts?: { sent: number; filled: number }) {
  const fields = readFields(row.fields)
  return {
    id: row.id as string,
    name: String(row.name || ''),
    intro: String(row.intro || ''),
    thanks: String(row.thanks || ''),
    fields,
    stageOnFill: row.stage_on_fill || null,
    active: row.active !== false,
    whatsapp: { state: whatsAppState(row), error: row.wa_error || null },
    sent: counts?.sent ?? 0,
    filled: counts?.filled ?? 0,
    updated_at: row.updated_at || row.created_at || null,
  }
}

/** The workspace's forms, newest change first. Before the tables exist there are none (nothing is set up to read). */
export async function listForms(db: any, organizationId: string, options: { activeOnly?: boolean; withCounts?: boolean } = {}) {
  let query = db.from('lead_forms').select('*').eq('organization_id', organizationId)
  if (options.activeOnly) query = query.eq('active', true)
  const { data, error } = await query.order('updated_at', { ascending: false }).limit(200)
  if (error) {
    if (isMissingForms(error)) return []
    throw new Error(error.message)
  }
  const counts = new Map<string, { sent: number; filled: number }>()
  if (options.withCounts && data?.length) {
    // Paged: one read stops at 1,000 rows
    const { rows: requests } = await allRows((from, to) => db.from('lead_form_requests').select('id, form_id, status').eq('organization_id', organizationId).neq('status', 'cancelled').order('id').range(from, to), { max: 50_000 })
    for (const r of requests) {
      if (!r.form_id) continue
      const row = counts.get(r.form_id) || { sent: 0, filled: 0 }
      row.sent++
      if (r.status === 'filled') row.filled++
      counts.set(r.form_id, row)
    }
  }
  return (data || []).map((row: any) => formView(row, counts.get(row.id)))
}

export async function getForm(db: any, organizationId: string, id: string) {
  const { data, error } = await db.from('lead_forms').select('*').eq('organization_id', organizationId).eq('id', id).maybeSingle()
  if (error) {
    if (isMissingForms(error)) return null
    throw new Error(error.message)
  }
  return data || null
}

/** Make or change a form. A changed question needs a new WhatsApp form, published the next time it is sent. */
export async function saveForm(actor: PipelineActor, input: FormInput, id?: string | null) {
  const { db, organizationId } = actor
  const now = new Date().toISOString()
  const values = { name: input.name, intro: input.intro, fields: input.fields, thanks: input.thanks, stage_on_fill: input.stageOnFill, active: input.active, updated_at: now }
  if (id) {
    const before = await getForm(db, organizationId, id)
    if (!before) return { error: 'This form is not there any more.' }
    const changed = formHash({ name: before.name, intro: before.intro, fields: readFields(before.fields) }) !== formHash(input)
    const result = await withFormsSchema(() => db.from('lead_forms').update({ ...values, ...(changed && before.wa_status === 'failed' ? { wa_status: 'none', wa_error: null } : {}) })
      .eq('organization_id', organizationId).eq('id', id).select('*').maybeSingle())
    failed(result, 'The form')
    return { form: result.data }
  }
  const result = await withFormsSchema(() => db.from('lead_forms').insert({ organization_id: organizationId, created_by: actor.userId, ...values }).select('*').maybeSingle())
  failed(result, 'The form')
  return { form: result.data }
}

/** Remove a form. One that was already sent stays (its answers keep their questions) but is switched off. */
export async function removeForm(actor: PipelineActor, id: string): Promise<{ removed: boolean; archived: boolean }> {
  const { db, organizationId } = actor
  const { count, error: countError } = await db.from('lead_form_requests').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('form_id', id)
  // Could not tell whether it was sent: never delete on a guess
  if (countError) throw new Error(countError.message)
  if ((count || 0) > 0) {
    const { error } = await db.from('lead_forms').update({ active: false, updated_at: new Date().toISOString() }).eq('organization_id', organizationId).eq('id', id)
    if (error) throw new Error(error.message)
    return { removed: false, archived: true }
  }
  const { error } = await db.from('lead_forms').delete().eq('organization_id', organizationId).eq('id', id)
  if (error) throw new Error(error.message)
  return { removed: true, archived: false }
}

/**
 * Publish the form on the business's WhatsApp (a Meta Flow made from its questions). Meta's published forms cannot be
 * changed, so a changed form gets a new one; the requests already sent keep the one they were sent with.
 */
export async function publishWhatsAppForm(db: any, organization: any, form: any, options: { fetcher?: typeof fetch; now?: number } = {}): Promise<{ flowId: string } | { problem: string }> {
  if (whatsAppState(form) === 'ready') return { flowId: form.wa_flow_id }
  if (asksForFile(readFields(form.fields))) return { problem: 'This form asks for a photo or file, so it goes as a link.' }
  let credentials: MetaCredentials
  try {
    credentials = getMetaCredentials(organization)
  } catch {
    return { problem: 'WhatsApp forms need WhatsApp connected through Meta (Settings → WhatsApp). The form can still go as a link.' }
  }
  const fields = readFields(form.fields)
  const hash = formHash({ name: form.name, intro: form.intro, fields })
  const save = (patch: Record<string, unknown>) => db.from('lead_forms').update(patch).eq('id', form.id).then(() => null, () => null)
  const markReady = async (id: string) => {
    const ready = { wa_flow_id: id, wa_hash: hash, wa_status: 'ready', wa_error: null }
    await save(ready)
    Object.assign(form, ready)
    return { flowId: id }
  }
  let flowId: string | null = null
  try {
    const json = compileMetaFlowJSON(formScreens({ name: form.name, intro: form.intro, fields }))
    const stamp = new Date(options.now ?? Date.now()).toISOString().slice(0, 16).replace('T', ' ')
    // A draft left from a failed try of these same questions is reused; changed questions start a new one
    let draft = form.wa_hash === hash && form.wa_status !== 'ready' ? form.wa_flow_id : null
    if (draft) {
      // An earlier try may have published it and lost the answer (time-out): use it; a form Meta no longer lets us edit starts over
      const remote = await remoteStatus(credentials, draft, options.fetcher)
      if (remote === 'PUBLISHED') return await markReady(draft)
      if (remote !== 'DRAFT') draft = null
    }
    const id = await uploadNativeFlow(credentials, { name: `${String(form.name).slice(0, 40)} · ${stamp}`, categories: ['LEAD_GENERATION'], flow_id_meta: draft },
      json, async (newId) => { await save({ wa_flow_id: newId, wa_hash: hash, wa_status: 'draft' }) }, options.fetcher)
    flowId = id
    await metaRequest(credentials, `${id}/publish`, { method: 'POST' }, options.fetcher)
    return await markReady(id)
  } catch (error: any) {
    // The publish may have gone through even though its answer did not come back
    const id = flowId || form.wa_flow_id
    if (id && form.wa_hash === hash) {
      const remote = await remoteStatus(credentials, id, options.fetcher)
      if (remote === 'PUBLISHED') return await markReady(id)
    }
    const problem = `WhatsApp did not accept this form: ${String(error?.message || error).slice(0, 200)}`
    await save({ wa_status: 'failed', wa_error: problem, wa_hash: hash })
    return { problem }
  }
}

/** The form's state on Meta (DRAFT, PUBLISHED, DEPRECATED…), or null when Meta could not be asked. */
async function remoteStatus(credentials: MetaCredentials, flowId: string, fetcher?: typeof fetch): Promise<string | null> {
  try {
    return String((await metaRequest(credentials, `${flowId}?fields=id,status`, {}, fetcher)).status || '') || null
  } catch {
    return null
  }
}

// ── Forms sent from a deal ──────────────────────────────────────────────────

const REQUEST_COLUMNS = 'id, form_id, lead_id, contact_id, token, status, channel, form_name, snapshot, wa_flow_id, sent_by, sent_at, opened_at, filled_at, filled_via, answers'

export const newFormToken = () => randomBytes(18).toString('base64url')

/** Make the request (its own link) for a deal. `channel`: how it will go: as a link, or as a WhatsApp form. */
export async function createRequest(actor: PipelineActor, lead: any, form: any, channel: 'link' | 'whatsapp') {
  const { db, organizationId } = actor
  const snapshot = snapshotOf(form)
  const result = await withFormsSchema(() => db.from('lead_form_requests').insert({
    organization_id: organizationId, form_id: form.id, lead_id: lead.id, contact_id: lead.contact_id || null, token: newFormToken(), status: 'sent',
    channel, form_name: snapshot.name, snapshot, sent_by: actor.userId,
  }).select(REQUEST_COLUMNS).maybeSingle())
  failed(result, 'The form')
  return result.data
}

export async function listRequests(db: any, organizationId: string, leadId: string) {
  const { data, error } = await db.from('lead_form_requests').select(REQUEST_COLUMNS).eq('organization_id', organizationId).eq('lead_id', leadId).order('sent_at', { ascending: false }).limit(50)
  if (error) {
    if (isMissingForms(error)) return []
    throw new Error(error.message)
  }
  return data || []
}

export async function findRequest(db: any, organizationId: string, id: string) {
  const { data } = await db.from('lead_form_requests').select(REQUEST_COLUMNS).eq('organization_id', organizationId).eq('id', id).maybeSingle()
  return data || null
}

/** Stop a form the customer has not filled (sent by mistake): its link says so. */
export async function cancelRequest(actor: PipelineActor, leadId: string, id: string) {
  const { db, organizationId } = actor
  const { data, error } = await db.from('lead_form_requests').update({ status: 'cancelled' }).eq('organization_id', organizationId).eq('lead_id', leadId).eq('id', id).in('status', ['sent', 'opened']).select(REQUEST_COLUMNS).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return { error: 'This form was already filled or cancelled.' }
  await logActivity(actor, data.lead_id, 'form', `Form cancelled: ${data.form_name}`)
  return { request: data }
}

/** A request by its link code, for the customer's page. */
export async function requestByToken(db: any, token: string) {
  const { data, error } = await db.from('lead_form_requests').select('*').eq('token', token).maybeSingle()
  if (error) return null
  return data || null
}

/** The business as the form page shows it: Front Desk details, then the workspace's own. */
export async function formBusiness(db: any, organizationId: string): Promise<{ name: string; logo: string | null; phone: string | null }> {
  const [{ data: org }, { data: desk }] = await Promise.all([
    db.from('organizations').select('name, contact_phone').eq('id', organizationId).maybeSingle(),
    db.from('salon_settings').select('*').eq('organization_id', organizationId).maybeSingle().then((r: any) => r, () => ({ data: null })),
  ])
  const logo = String(desk?.logo_url || '')
  // With its country code (a Front Desk number may be saved as "98765 43210"), so Call and WhatsApp reach it
  return { name: String(desk?.business_name || org?.name || 'Form'), logo: /^https:\/\//.test(logo) ? logo : null, phone: parsePhoneNumber(desk?.phone) || parsePhoneNumber(org?.contact_phone) }
}

const historyLine = (db: any, request: any, content: string) =>
  db.from('lead_activities').insert({ organization_id: request.organization_id, lead_id: request.lead_id, user_id: null, activity_type: 'form', content: content.slice(0, 4000) })

/** The first time the customer opens the form's link, the deal says so. */
export async function markOpened(db: any, request: any, now = Date.now()) {
  if (request.opened_at || requestStatus(request) !== 'sent') return
  const { data } = await db.from('lead_form_requests').update({ opened_at: new Date(now).toISOString(), status: 'opened' }).eq('id', request.id).eq('status', 'sent').select('id').maybeSingle()
  if (data) await historyLine(db, request, `The customer opened the form: ${request.form_name}`).then(() => null, () => null)
}

/**
 * Save the customer's answers, once. The deal's history gets them, its owner a pop-up, and the deal moves to the
 * form's stage (when it set one and the deal is still open).
 */
export type SaveRefusal = { error: string; reason: 'cancelled' | 'filled' | 'failed' }

export async function saveAnswers(db: any, request: any, answers: Answers, via: 'web' | 'whatsapp', now = Date.now()): Promise<{ ok: true } | SaveRefusal> {
  const status = requestStatus(request)
  if (status === 'cancelled') return { error: 'The business has cancelled this form.', reason: 'cancelled' }
  if (status === 'filled') return { error: 'This form was already filled. Thank you!', reason: 'filled' }
  const at = new Date(now).toISOString()
  const { data, error } = await db.from('lead_form_requests').update({ status: 'filled', filled_at: at, filled_via: via, answers, opened_at: request.opened_at || at })
    .eq('id', request.id).in('status', ['sent', 'opened']).select('id').maybeSingle()
  if (error) return { error: 'Your answers could not be saved. Please try again.', reason: 'failed' }
  if (!data) return { error: 'This form was already filled. Thank you!', reason: 'filled' }

  const snapshot = (request.snapshot || {}) as FormSnapshot
  const fields = readFields(snapshot.fields)
  const summary = answersSummary(fields, answers)
  await historyLine(db, request, `Form filled${via === 'whatsapp' ? ' on WhatsApp' : ''}: ${request.form_name}${summary ? `. ${summary}` : ''}`).then(() => null, () => null)

  const { data: lead } = await db.from('leads').select('id, title, status, assigned_to, pipeline_stage_id').eq('id', request.lead_id).maybeSingle()
  const patch: Record<string, unknown> = { last_activity_at: at }
  if (request.form_id && lead?.status === 'active') {
    const { data: form } = await db.from('lead_forms').select('stage_on_fill').eq('id', request.form_id).maybeSingle()
    const stage = form?.stage_on_fill
    if (stage && stage !== lead.pipeline_stage_id) {
      const { data: known } = await db.from('pipeline_stages').select('id, name').eq('organization_id', request.organization_id).eq('id', stage).maybeSingle()
      if (known) {
        patch.pipeline_stage_id = known.id
        await historyLine(db, request, `Moved to ${known.name} (the form was filled)`).then(() => null, () => null)
      }
    }
  }
  await db.from('leads').update(patch).eq('id', request.lead_id).then(() => null, () => null)
  await sendPush(db, { organizationId: request.organization_id, ...(lead?.assigned_to ? { userIds: [lead.assigned_to] } : {}) }, {
    kind: 'deal', title: `Form filled: ${request.form_name}`, body: [lead?.title, summary].filter(Boolean).join(' · ').slice(0, 180), open: 'deals', tag: `form:${request.id}`,
  }).catch(() => 0)
  return { ok: true }
}

/** A filled WhatsApp form (its token names the request). Returns false when the token is not one of ours. */
export async function handleFormReply(db: any, organizationId: string, token: unknown, response: Record<string, unknown> | null | undefined): Promise<boolean> {
  const id = requestFromFlowToken(token)
  if (!id) return false
  // A read or save that fails throws, so the webhook answers 500 and WhatsApp sends the answers again (saved once)
  const { data: request, error } = await db.from('lead_form_requests').select('*').eq('organization_id', organizationId).eq('id', id).maybeSingle()
  if (error) throw new Error(`The form could not be read: ${error.message}`)
  if (!request) return true // ours, but gone (the deal was deleted): nothing else should treat it as another form
  const fields = readFields((request.snapshot || {}).fields)
  const saved = await saveAnswers(db, request, answersFromWhatsApp(fields, response), 'whatsapp')
  if ('reason' in saved && saved.reason === 'failed') throw new Error(saved.error)
  return true
}

/** The WhatsApp message that opens a form inside the chat. */
export function buildFormFlowMessage(phone: string, input: { flowId: string; requestId: string; body: string; screen: string }) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: phone.replace(/[^\d]/g, ''),
    type: 'interactive',
    interactive: {
      type: 'flow',
      body: { text: input.body.slice(0, 1024) },
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          mode: 'published',
          flow_id: input.flowId,
          flow_token: formFlowToken(input.requestId),
          flow_cta: FORM_BUTTON,
          flow_action: 'navigate',
          flow_action_payload: { screen: input.screen },
        },
      },
    },
  }
}

/**
 * Send a request to the customer on WhatsApp: as a WhatsApp form when it can be published, else its link as a text.
 * WhatsApp only delivers either within 24 hours of the customer's last message; when that window is closed nothing is
 * sent and the screen offers "Send from my WhatsApp" or the link.
 */
export async function sendRequestOnWhatsApp(actor: PipelineActor, input: { lead: any; request: any; form: any; organization: any; link: string; business: string }) {
  const { db, organizationId } = actor
  const { data: contact } = input.lead.contact_id
    ? await db.from('contacts').select('first_name, last_name, phone_number, whatsapp_number').eq('organization_id', organizationId).eq('id', input.lead.contact_id).maybeSingle()
    : { data: null }
  const phone = String(contact?.whatsapp_number || contact?.phone_number || '').replace(/[^\d]/g, '')
  if (phone.length < 8) return { sent: false, error: 'This deal has no customer phone number. Add one, or copy the link.' }
  const customer = contact ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() : ''
  const words = formMessage({ customer, business: input.business, form: input.request.form_name, link: input.link })

  // WhatsApp delivers nothing outside the 24-hour window: say so before making a WhatsApp form on Meta
  if (windowIsClosed(await lastCustomerMessageAt(db, organizationId, phone))) {
    return { sent: false, windowClosed: true, error: 'This customer has not messaged you in the last 24 hours, so WhatsApp would not deliver it.' }
  }
  const published: { flowId: string } | { problem: string } = asksForFile(readFields(input.form.fields))
    ? { problem: '' } // a form that asks for a file goes as a link
    : await publishWhatsAppForm(db, input.organization, input.form)
  if ('flowId' in published) {
    const first = String(customer).split(/\s+/)[0]
    const body = `${first ? `Hi ${first}, please` : 'Please'} fill in this short form${input.business ? ` for ${input.business}` : ''}: ${input.request.form_name}`
    const outcome = await sendToCustomer(db, organizationId, phone, {
      payload: buildFormFlowMessage(phone, { flowId: published.flowId, requestId: input.request.id, body, screen: 'STEP_A' }),
      logBody: `[Form sent: ${input.request.form_name}]`,
    })
    if (outcome.sent) {
      await db.from('lead_form_requests').update({ channel: 'whatsapp', wa_flow_id: published.flowId }).eq('id', input.request.id)
      return { sent: true, how: 'form' as const }
    }
    if (outcome.windowClosed) return { sent: false, windowClosed: true, error: outcome.error }
    // Meta refused the form message: the link goes instead
  }
  const outcome = await sendToCustomer(db, organizationId, phone, { text: words, logBody: words })
  if (outcome.sent) return { sent: true, how: 'link' as const, note: 'problem' in published ? published.problem || undefined : undefined }
  return { sent: false, windowClosed: outcome.windowClosed, error: outcome.error }
}

// ── Dashboard ───────────────────────────────────────────────────────────────

/** Every form sent since `since` (and the ones still waiting from before), for the dashboard. */
export async function requestsForDashboard(db: any, organizationId: string, since: string) {
  const columns = 'form_id, form_name, status, sent_by, sent_at, opened_at, filled_at'
  try {
    // Paged: one read stops at 1,000 rows
    const [recent, waiting] = await Promise.all([
      allRows((from, to) => db.from('lead_form_requests').select(columns).eq('organization_id', organizationId).gte('sent_at', since).order('id').range(from, to), { max: 50_000 }),
      allRows((from, to) => db.from('lead_form_requests').select(columns).eq('organization_id', organizationId).lt('sent_at', since).in('status', ['sent', 'opened']).order('id').range(from, to), { max: 50_000 }),
    ])
    return [...recent.rows, ...waiting.rows]
  } catch (error: any) {
    if (isMissingForms({ message: error?.message })) return []
    throw error
  }
}

// ── Files the customer attaches ─────────────────────────────────────────────

/** Private: customers send IDs, bills and certificates. The team opens them through links that expire (fileLinks). */
export const FORM_FILES_BUCKET = 'lead-form-files'

/**
 * A one-time address the customer's browser uploads one file to (straight to storage, so the app's request size limit
 * does not apply), inside this request's own folder for that question. The bucket is made the first time.
 */
export async function fileUploadAddress(db: any, request: any, input: { fieldId: unknown; fileName: unknown; size: unknown }, now = Date.now()): Promise<{ path: string; token: string; bucket: string } | { error: string; status: number }> {
  const status = requestStatus(request)
  if (status === 'filled') return { error: 'This form was already filled. Thank you!', status: 409 }
  if (status === 'cancelled') return { error: 'The business has cancelled this form.', status: 409 }
  const field = readFields((request.snapshot || {}).fields).find((f) => f.id === input.fieldId && f.type === 'file')
  if (!field) return { error: 'This question does not take a file.', status: 400 }
  const name = String(input.fileName || '').slice(-160)
  const problem = fileProblem(name, input.size)
  if (problem) return { error: problem, status: 400 }
  const path = `${fileFolder(request.organization_id, request.id, field.id)}${storedFileName(name, now)}`
  const sign = () => db.storage.from(FORM_FILES_BUCKET).createSignedUploadUrl(path)
  let { data, error } = await sign()
  if (error && /not.?found/i.test(error.message || '')) {
    await db.storage.createBucket(FORM_FILES_BUCKET, { public: false, fileSizeLimit: '10MB' }).catch(() => null)
    ;({ data, error } = await sign())
  }
  if (error || !data?.token) return { error: 'The upload could not start. Please try again.', status: 500 }
  return { path, token: data.token, bucket: FORM_FILES_BUCKET }
}

/** Links that open each stored file for an hour (for the team on the deal). A file that cannot be signed gets no link. */
export async function fileLinks(db: any, paths: string[], seconds = 3600): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))]
  if (!unique.length) return {}
  const { data, error } = await db.storage.from(FORM_FILES_BUCKET).createSignedUrls(unique, seconds)
  if (error || !Array.isArray(data)) return {}
  const links: Record<string, string> = {}
  for (const row of data) if (row?.path && row?.signedUrl) links[row.path] = row.signedUrl
  return links
}
