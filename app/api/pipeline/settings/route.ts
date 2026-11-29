import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, serverError } from '@/lib/pipeline/server'
import { readPipelineSettings, savePipelineSettings } from '@/lib/pipeline/auto-deal'

export const runtime = 'nodejs'

/**
 * Sales Pipeline settings (lib/pipeline/auto-deal.ts): "New chats become deals".
 * GET ?organizationId: everyone who uses the pipeline. PUT { organizationId, newChatDeal: {on, stageId} }: managers.
 */
export async function GET(request: NextRequest) {
  const access = await pipelineAccess(request, new URL(request.url).searchParams.get('organizationId'))
  if (!access.ok) return access.response
  return NextResponse.json({ success: true, settings: readPipelineSettings(access.ctx.organization?.pipeline_settings) })
}

export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'automation.manage')
  if (!access.ok) return access.response
  const { db, organizationId } = access.ctx
  const settings = readPipelineSettings({ newChatDeal: { on: body?.newChatDeal?.on === true, stageId: body?.newChatDeal?.stageId || null } })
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
