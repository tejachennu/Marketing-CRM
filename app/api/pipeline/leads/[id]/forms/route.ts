import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, serverError } from '@/lib/pipeline/server'
import { findLead, logActivity } from '@/lib/pipeline/store'
import { answerRows, fileNameOf, readFields, requestStatus } from '@/lib/pipeline/forms-rules'
import { cancelRequest, createRequest, fileLinks, formBusiness, getForm, listRequests, sendRequestOnWhatsApp } from '@/lib/pipeline/forms-store'
import { isUuid } from '@/lib/pipeline/rules'
import { appOrigin } from '@/lib/salon/server'

export const runtime = 'nodejs'

type Params = { params: Promise<{ id: string }> }

const NOT_FOUND = 'This deal was not found, or it belongs to someone else.'

/** A sent form as the deal sheet shows it: status, link, and the answers in question order (files with a link that opens
 *  them for an hour: they are kept private). */
const view = (origin: string, row: any, links: Record<string, string> = {}) => {
  const fields = readFields((row.snapshot || {}).fields)
  return {
    id: row.id, form_id: row.form_id, name: row.form_name, status: requestStatus(row), channel: row.channel, filled_via: row.filled_via || null,
    sent_at: row.sent_at, opened_at: row.opened_at, filled_at: row.filled_at, sent_by: row.sent_by,
    link: `${origin}/form/${row.token}`,
    answers: row.status === 'filled' ? answerRows(fields, row.answers).map(({ files, ...answer }) => (files ? { ...answer, files: files.map((path) => ({ name: fileNameOf(path), url: links[path] || null })) } : answer)) : [],
    questions: fields.length,
  }
}

// GET ?organizationId: the forms sent from this deal, newest first, with their status and answers
export async function GET(request: NextRequest, { params }: Params) {
  const { id } = await params
  const access = await pipelineAccess(request, new URL(request.url).searchParams.get('organizationId'))
  if (!access.ok) return access.response
  const { db, organizationId, actor } = access.ctx
  try {
    const lead = await findLead(actor, id)
    if (!lead) return NextResponse.json({ error: NOT_FOUND }, { status: 404 })
    const origin = appOrigin(request)
    const rows = await listRequests(db, organizationId, lead.id)
    const paths = rows.flatMap((row: any) => (row.status === 'filled' ? answerRows(readFields((row.snapshot || {}).fields), row.answers).flatMap((a) => a.files || []) : []))
    const links = await fileLinks(db, paths)
    return NextResponse.json({ success: true, requests: rows.map((row: any) => view(origin, row, links)) })
  } catch (error) {
    return serverError('deal forms', error)
  }
}

// POST { organizationId, formId, send: 'whatsapp' | 'link' }: make the form's link for this deal; with 'whatsapp' it is
//   also sent to the customer (as a WhatsApp form when it can be, else the link). The answer says how it went.
// POST { organizationId, action: 'cancel', requestId }: stop a form the customer has not filled
// POST { organizationId, action: 'shared', requestId, how }: note in the deal's history that it was shared another way
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'records.write')
  if (!access.ok) return access.response
  const { db, organizationId, actor, organization } = access.ctx
  try {
    const lead = await findLead(actor, id)
    if (!lead) return NextResponse.json({ error: NOT_FOUND }, { status: 404 })
    const origin = appOrigin(request)
    const list = async () => (await listRequests(db, organizationId, lead.id)).map((row: any) => view(origin, row))

    if (body?.action === 'cancel') {
      if (!isUuid(body.requestId)) return NextResponse.json({ error: 'Choose a form.' }, { status: 400 })
      const result = await cancelRequest(actor, lead.id, body.requestId)
      if ('error' in result) return NextResponse.json({ error: result.error }, { status: 409 })
      return NextResponse.json({ success: true, requests: await list() })
    }
    if (body?.action === 'shared') {
      const how = body.how === 'copy' ? 'Copied the link to the form' : 'Shared the form from my WhatsApp'
      const name = String(body.name || '').slice(0, 80)
      await logActivity(actor, lead.id, 'form', `${how}${name ? `: ${name}` : ''}`)
      return NextResponse.json({ success: true })
    }

    if (!isUuid(body?.formId)) return NextResponse.json({ error: 'Choose a form.' }, { status: 400 })
    const form = await getForm(db, organizationId, body.formId)
    if (!form || form.active === false) return NextResponse.json({ error: 'This form is switched off or was removed.' }, { status: 404 })
    if (!readFields(form.fields).length) return NextResponse.json({ error: 'This form has no questions yet.' }, { status: 400 })
    const send = body.send === 'whatsapp' ? 'whatsapp' : 'link'
    const made = await createRequest(actor, lead, form, send === 'whatsapp' ? 'whatsapp' : 'link')
    const link = `${origin}/form/${made.token}`

    if (send === 'link') {
      await logActivity(actor, lead.id, 'form', `Form link made: ${made.form_name}`)
      return NextResponse.json({ success: true, request: view(origin, made), requests: await list() })
    }
    const business = (await formBusiness(db, organizationId)).name
    const outcome = await sendRequestOnWhatsApp(actor, { lead, request: made, form, organization, link, business })
    if (outcome.sent) {
      await logActivity(actor, lead.id, 'form', outcome.how === 'form' ? `Sent the WhatsApp form: ${made.form_name}` : `Sent the form link on WhatsApp: ${made.form_name}`)
    } else {
      // Not sent: the link is kept so it can go from the person's own WhatsApp or be copied
      await db.from('lead_form_requests').update({ channel: 'link' }).eq('id', made.id)
      await logActivity(actor, lead.id, 'form', `Form link made: ${made.form_name}`)
    }
    return NextResponse.json({
      success: true, sent: outcome.sent, how: outcome.sent ? outcome.how : null, problem: outcome.sent ? ('note' in outcome ? outcome.note || null : null) : outcome.error || null,
      windowClosed: 'windowClosed' in outcome ? Boolean(outcome.windowClosed) : false,
      request: { ...view(origin, made), channel: outcome.sent && outcome.how === 'form' ? 'whatsapp' : 'link' }, requests: await list(),
    })
  } catch (error) {
    return serverError('send form', error)
  }
}
