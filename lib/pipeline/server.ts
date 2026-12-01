/**
 * Server-side helpers for the Sales Pipeline screens' API: who may do what. Every route goes
 * through pipelineAccess, so a workspace that switched the connector off gets a clear refusal.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdminClient, verifyOrgAccess } from '../api-auth-helper'
import { isConnectorOn } from '../connectors'
import { can, canAssign, canSeeAllLeads, isReadOnly, type Permission } from '../rbac'
import { withPipelineSchema } from './schema'
import type { PipelineActor } from './store'
import { businessCurrency } from '../money'
import { hasAccess, isAccessKey, type AccessKey } from '../team-permissions'

export interface PipelineContext {
  db: any
  user: any
  organizationId: string
  organization: Record<string, any>
  actor: PipelineActor
  currency: string
}

export type PipelineAccess = { ok: true; ctx: PipelineContext } | { ok: false; response: NextResponse }

export const PIPELINE_OFF_MESSAGE = 'Sales Pipeline is switched off for this workspace. An admin can switch it on in Connectors.'

/** `need`: a role permission (lib/rbac.ts) or a connector switch (lib/team-permissions.ts, e.g. 'leads_setup') */
export async function pipelineAccess(request: NextRequest, organizationId: string | null | undefined, need?: Permission | AccessKey): Promise<PipelineAccess> {
  const access = await verifyOrgAccess(request, organizationId || null, !need ? {} : isAccessKey(need) ? { access: need } : { permission: need })
  if (!access.authorized) return { ok: false, response: NextResponse.json({ error: access.error }, { status: access.status }) }
  const db = getSupabaseAdminClient()
  // Every column, so the switch reads as on before its migration has run
  const { data: organization, error } = await withPipelineSchema(() => db.from('organizations').select('*').eq('id', organizationId).maybeSingle())
  if (error || !organization) return { ok: false, response: NextResponse.json({ error: error?.message || 'Workspace not found' }, { status: error ? 500 : 404 }) }
  // Consular Helpdesk has no Connectors page, so its switch stays on and it keeps the pipeline
  if (!isConnectorOn(organization, 'pipeline')) {
    return { ok: false, response: NextResponse.json({ error: PIPELINE_OFF_MESSAGE }, { status: 403 }) }
  }
  const user = access.user
  const actor: PipelineActor = { db, organizationId: String(organizationId), userId: user?.id || null, seeAll: canSeeAllLeads(user), canAssign: hasAccess(user, 'leads_assign') }
  return { ok: true, ctx: { db, user, organizationId: String(organizationId), organization, actor, currency: businessCurrency(organization) } }
}

/** What this person may do, for the screens to show only the buttons that work. */
export function permissionsOf(user: any) {
  return {
    id: user?.id || null,
    seeAll: canSeeAllLeads(user),
    // Give deals to others, delete deals, change stages: managers, or agents allowed in Team (lib/team-permissions.ts)
    canAssign: hasAccess(user, 'leads_assign'),
    canDelete: hasAccess(user, 'leads_delete'),
    readOnly: isReadOnly(user),
    canManage: hasAccess(user, 'leads_setup'),
  }
}

/** The workspace's teammates, for owners and the reports. */
export async function teamOf(db: any, organizationId: string) {
  // Every column (`read_only` and the see-all switches came later): someone set to "only look" never gets a deal
  const { data, error } = await db.from('users').select('*').eq('organization_id', organizationId).order('full_name')
  if (error) throw new Error(error.message)
  return (data || []).map((u: any) => ({ id: u.id, full_name: u.full_name || null, email: u.email || null, role: u.role || null, read_only: u.read_only === true }))
}

export function serverError(where: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`[Pipeline ${where}]`, message)
  return NextResponse.json({ error: message || 'Something went wrong. Please try again.' }, { status: 500 })
}
