import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdminClient, verifyOrgAccess } from '@/lib/api-auth-helper'
import { parseAutoAssign, readAutoAssign, replyingTeam, withTeamAccessSchema } from '@/lib/team-access'

export const runtime = 'nodejs'

/**
 * New chats and leads shared out in turn (lib/team-access.ts).
 * GET ?organizationId: the settings and who can take work (everyone in the workspace can look).
 * PUT { organizationId, chats: {on, members}, leads: {on, members} }: managers and admins (records.assign).
 */
export async function GET(request: NextRequest) {
  const organizationId = new URL(request.url).searchParams.get('organizationId')
  const access = await verifyOrgAccess(request, organizationId)
  if (!access.authorized) return NextResponse.json({ error: access.error }, { status: access.status })
  const db = getSupabaseAdminClient()
  const [{ data: org }, team] = await Promise.all([db.from('organizations').select('*').eq('id', organizationId).maybeSingle(), replyingTeam(db, String(organizationId))])
  return NextResponse.json({ settings: readAutoAssign(org?.auto_assign), team: [...team].map(([id, name]) => ({ id, name })) })
}

export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await verifyOrgAccess(request, body?.organizationId, { permission: 'records.assign' })
  if (!access.authorized) return NextResponse.json({ error: access.error }, { status: access.status })
  const db = getSupabaseAdminClient()
  const team = await replyingTeam(db, body.organizationId)
  const parsed = parseAutoAssign(body, new Set(team.keys()))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { error } = await withTeamAccessSchema(() => db.from('organizations').update({ auto_assign: parsed.settings }).eq('id', body.organizationId))
  if (error) return NextResponse.json({ error: 'The settings could not be saved. Please try again in a minute.' }, { status: 500 })
  return NextResponse.json({ success: true, settings: parsed.settings })
}
