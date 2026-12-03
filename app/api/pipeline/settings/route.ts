import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, serverError } from '@/lib/pipeline/server'
import { readPipelineSettings, savePipelineSettings } from '@/lib/pipeline/auto-deal'
import { cleanCategories } from '@/lib/pipeline/categories'

export const runtime = 'nodejs'

/**
 * Sales Pipeline settings (lib/pipeline/auto-deal.ts): "New chats become deals", and the deal categories with their
 * sub-categories (lib/pipeline/categories.ts).
 * GET ?organizationId: everyone who uses the pipeline. PUT { organizationId, newChatDeal?: {on, stageId}, categories?: [{id?,
 * name, subs: [{id?, name}]}] }: people allowed to set up the pipeline. Only what is sent changes.
 */
export async function GET(request: NextRequest) {
  const access = await pipelineAccess(request, new URL(request.url).searchParams.get('organizationId'))
  if (!access.ok) return access.response
  return NextResponse.json({ success: true, settings: readPipelineSettings(access.ctx.organization?.pipeline_settings) })
}

export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'leads_setup')
  if (!access.ok) return access.response
  const { db, organizationId } = access.ctx
  const current = readPipelineSettings(access.ctx.organization?.pipeline_settings)
  const settings = readPipelineSettings({
    newChatDeal: body?.newChatDeal !== undefined ? { on: body.newChatDeal?.on === true, stageId: body.newChatDeal?.stageId || null } : current.newChatDeal,
    categories: body?.categories !== undefined ? cleanCategories(body.categories) : current.categories,
  })
  if (Array.isArray(body?.categories) && body.categories.some((c: any) => String(c?.name ?? '').trim()) && !settings.categories.length) {
    return NextResponse.json({ error: 'Give each category a name.', field: 'categories' }, { status: 400 })
  }
  try {
    if (settings.newChatDeal.stageId) {
      const { data } = await db.from('pipeline_stages').select('id').eq('organization_id', organizationId).eq('id', settings.newChatDeal.stageId).maybeSingle()
      if (!data) return NextResponse.json({ error: 'That stage is not in this workspace.', field: 'stageId' }, { status: 400 })
    }
    await savePipelineSettings(db, organizationId, settings)
    return NextResponse.json({ success: true, settings })
  } catch (error) {
    return serverError('settings', error)
  }
}
