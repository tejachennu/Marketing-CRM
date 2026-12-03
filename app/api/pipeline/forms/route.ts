import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, permissionsOf, serverError } from '@/lib/pipeline/server'
import { cleanForm } from '@/lib/pipeline/forms-rules'
import { formView, getForm, listForms, publishWhatsAppForm, removeForm, saveForm } from '@/lib/pipeline/forms-store'
import { isUuid } from '@/lib/pipeline/rules'
import { loadStages } from '@/lib/pipeline/store'

export const runtime = 'nodejs'

// GET ?organizationId[&all=1]: the forms a deal can send (everyone in the pipeline). all=1 (people who set the pipeline
// up): every form, switched-off ones too, with how many were sent and filled, and the stages a filled form can move to.
export async function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams
  const access = await pipelineAccess(request, params.get('organizationId'))
  if (!access.ok) return access.response
  const { db, organizationId, user } = access.ctx
  try {
    const manage = permissionsOf(user).canManage
    const all = params.get('all') === '1' && manage
    const [forms, stages] = await Promise.all([
      listForms(db, organizationId, { activeOnly: !all, withCounts: all }),
      all ? loadStages(db, organizationId) : Promise.resolve([]),
    ])
    return NextResponse.json({ success: true, forms, stages: stages.map((s: any) => ({ id: s.id, name: s.name, position: s.position })), canManage: manage })
  } catch (error) {
    return serverError('forms', error)
  }
}

// POST { organizationId, name, intro, fields: [{ id?, label, type, required, options?, hint? }], thanks, stageOnFill, active }: a new form
// POST { organizationId, action: 'whatsapp', id }: publish the form on WhatsApp now (it is also done by itself on first send)
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'leads_setup')
  if (!access.ok) return access.response
  const { db, organizationId, actor, organization } = access.ctx
  try {
    if (body?.action === 'whatsapp') {
      if (!isUuid(body.id)) return NextResponse.json({ error: 'Choose a form.' }, { status: 400 })
      const form = await getForm(db, organizationId, body.id)
      if (!form) return NextResponse.json({ error: 'This form is not there any more.' }, { status: 404 })
      const result = await publishWhatsAppForm(db, organization, form)
      const fresh = await getForm(db, organizationId, body.id)
      if ('problem' in result) return NextResponse.json({ error: result.problem, form: fresh ? formView(fresh) : null }, { status: 422 })
      return NextResponse.json({ success: true, form: formView(fresh || form) })
    }
    const parsed = cleanForm(body)
    if ('error' in parsed) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 })
    const result = await saveForm(actor, parsed.value)
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json({ success: true, form: formView(result.form) })
  } catch (error) {
    return serverError('form save', error)
  }
}

// PUT { organizationId, id, ...the form }: change a form (forms already sent keep the questions they were sent with)
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'leads_setup')
  if (!access.ok) return access.response
  if (!isUuid(body?.id)) return NextResponse.json({ error: 'Choose a form.' }, { status: 400 })
  const parsed = cleanForm(body)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 })
  try {
    const result = await saveForm(access.ctx.actor, parsed.value, body.id)
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 404 })
    return NextResponse.json({ success: true, form: formView(result.form) })
  } catch (error) {
    return serverError('form change', error)
  }
}

// DELETE ?organizationId&id: remove a form (one already sent is switched off instead, so its answers keep their questions)
export async function DELETE(request: NextRequest) {
  const params = new URL(request.url).searchParams
  const access = await pipelineAccess(request, params.get('organizationId'), 'leads_setup')
  if (!access.ok) return access.response
  const id = params.get('id')
  if (!isUuid(id)) return NextResponse.json({ error: 'Choose a form.' }, { status: 400 })
  try {
    const result = await removeForm(access.ctx.actor, String(id))
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    return serverError('form remove', error)
  }
}
