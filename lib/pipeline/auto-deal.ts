/**
 * A deal made by itself for every new chat (owner, 29 Nov 2026: Sales Pipeline "missing features": "a deal created
 * automatically from a new WhatsApp chat"). Set in Sales Pipeline → Stages → "New chats become deals".
 *
 * Kept in `organizations.pipeline_settings` {newChatDeal: {on, stageId}} (lock 724519045, migration
 * 20261218_pipeline_settings.sql). A customer who already has an open deal gets no second one. The deal goes to the
 * person who has the chat (Team → share new chats), else the next in turn when leads are shared.
 */

import { createAutoSetup, isMissingSchemaError, runMigrationSql } from '../schema-setup'
import { personForNewLead } from '../team-access'
import { isConnectorOn } from '../connectors'
import { cleanCategories, type DealCategory } from './categories'

export interface PipelineSettings {
  newChatDeal: { on: boolean; stageId: string | null }
  /** Deal categories and sub-categories the business set up (categories.ts) */
  categories: DealCategory[]
}

const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

/** The saved settings, cleaned (off unless switched on). */
export function readPipelineSettings(raw: unknown): PipelineSettings {
  const value = raw && typeof raw === 'object' ? (raw as any) : {}
  return {
    newChatDeal: { on: value.newChatDeal?.on === true, stageId: isUuid(value.newChatDeal?.stageId) ? value.newChatDeal.stageId : null },
    categories: cleanCategories(value.categories),
  }
}

/** "WhatsApp chat with Asha" (or the number when there is no name). */
export function newChatDealTitle(name: string | null | undefined, channel: 'whatsapp' | 'instagram' = 'whatsapp'): string {
  const who = String(name || '').trim() || 'a new customer'
  return `${channel === 'instagram' ? 'Instagram' : 'WhatsApp'} chat with ${who}`.slice(0, 120)
}

/** supabase/migrations/20261218_pipeline_settings.sql word for word. */
export const PIPELINE_SETTINGS_SQL = `-- Sales Pipeline settings (owner, 29 Nov 2026): "New chats become deals" and the stage they start in.
-- Safe to run more than once.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pipeline_settings JSONB NOT NULL DEFAULT '{}'::jsonb;

NOTIFY pgrst, 'reload schema';
`

export const PIPELINE_SETTINGS_LOCK = 724519045
export const pipelineSettingsSetup = createAutoSetup('Pipeline settings', (connectionString) => runMigrationSql(connectionString, PIPELINE_SETTINGS_SQL, PIPELINE_SETTINGS_LOCK))

export async function savePipelineSettings(db: any, organizationId: string, settings: PipelineSettings, setup: { ensure: () => Promise<boolean> } = pipelineSettingsSetup) {
  const write = () => db.from('organizations').update({ pipeline_settings: settings }).eq('id', organizationId)
  let result = await write()
  if (isMissingSchemaError(result.error, /pipeline_settings/) && (await setup.ensure())) {
    result = await write()
    for (let attempt = 1; attempt < 4 && isMissingSchemaError(result.error, /pipeline_settings/); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
      result = await write()
    }
  }
  if (result.error) throw new Error(isMissingSchemaError(result.error, /pipeline_settings/) ? 'The setting could not be saved yet. Please try again in a minute.' : result.error.message)
}

/**
 * Make a deal for a chat that just started, when the business wants that. Never a second open deal for the same
 * customer. Returns the deal id, or null. Never throws (a message must still be saved when this fails).
 */
export async function dealForNewChat(db: any, organizationId: string, chat: { id: string; contact_id?: string | null; assigned_to?: string | null }, contact: { first_name?: string | null; last_name?: string | null; phone_number?: string | null } | null, channel: 'whatsapp' | 'instagram' = 'whatsapp'): Promise<string | null> {
  try {
    if (!chat?.contact_id) return null
    const { data: org } = await db.from('organizations').select('*').eq('id', organizationId).maybeSingle()
    const settings = readPipelineSettings(org?.pipeline_settings).newChatDeal
    // Only while the Sales Pipeline add-on is switched on
    if (!settings.on || !isConnectorOn(org, 'pipeline')) return null
    const { data: open } = await db.from('leads').select('id').eq('organization_id', organizationId).eq('contact_id', chat.contact_id).eq('status', 'active').limit(1)
    if (open?.length) return null
    let stageId = settings.stageId
    if (stageId) {
      const { data: stage } = await db.from('pipeline_stages').select('id').eq('organization_id', organizationId).eq('id', stageId).maybeSingle()
      if (!stage) stageId = null
    }
    if (!stageId) {
      const { data: first } = await db.from('pipeline_stages').select('id').eq('organization_id', organizationId).order('position').limit(1)
      stageId = first?.[0]?.id || null
    }
    const owner = chat.assigned_to || (await personForNewLead(db, organizationId, chat.contact_id))
    const name = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim() || contact?.phone_number || ''
    const now = new Date().toISOString()
    const { data: deal, error } = await db.from('leads').insert({
      organization_id: organizationId, contact_id: chat.contact_id, title: newChatDealTitle(name, channel), status: 'active', priority: 'medium',
      source: channel, pipeline_stage_id: stageId, assigned_to: owner || null, last_activity_at: now,
    }).select('id').single()
    if (error || !deal) return null
    await db.from('lead_activities').insert({ organization_id: organizationId, lead_id: deal.id, user_id: null, activity_type: 'creation', content: `Made from a new ${channel === 'instagram' ? 'Instagram' : 'WhatsApp'} chat` })
    await db.from('conversations').update({ lead_id: deal.id }).eq('id', chat.id).eq('organization_id', organizationId)
    return deal.id
  } catch (error: any) {
    console.error('[Pipeline] Could not make a deal for a new chat:', error?.message)
    return null
  }
}
