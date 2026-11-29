/**
 * Who sees and gets which chats and leads (owner, 29 Nov 2026: "team management lead assignment and chats all allow or
 * few allow or assign chats").
 *
 * - Each person's access, set apart for chats and leads: `users.see_all_chats` / `users.see_all_leads` (empty = the older
 *   single `see_all` switch; the rules are `canSeeAllChats` / `canSeeAllLeads` in lib/rbac.ts).
 * - Sharing new work out by itself, one by one (round robin), to the people the business picks:
 *   `organizations.auto_assign` {chats: {on, members}, leads: {on, members}} with a turn counter per kind
 *   (`auto_assign_chat_turn`, `auto_assign_lead_turn`) moved with compare-and-set, so two chats arriving together never
 *   go to the same person by mistake.
 * - A customer stays with one person: a new chat goes to whoever owns that customer's open deal, and a new deal to
 *   whoever has their chat, before the turn is used.
 *
 * The pure rules are at the top (safe for the browser); the database part needs the service client.
 */

import { createAutoSetup, isMissingSchemaError, runMigrationSql } from './schema-setup'

// ── Rules (pure) ─────────────────────────────────────────────────────────────

export type ShareKind = 'chats' | 'leads'

export interface ShareSetting {
  on: boolean
  /** Who gets new ones, in turn (user ids, in the order picked) */
  members: string[]
}

export interface AutoAssignSettings {
  chats: ShareSetting
  leads: ShareSetting
}

export const MAX_SHARE_MEMBERS = 50

const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

function readShare(raw: any): ShareSetting {
  const members = Array.isArray(raw?.members) ? [...new Set(raw.members.filter(isUuid) as string[])].slice(0, MAX_SHARE_MEMBERS) : []
  return { on: raw?.on === true && members.length > 0, members }
}

/** The saved settings, cleaned (anything odd = off). */
export function readAutoAssign(raw: unknown): AutoAssignSettings {
  const value = raw && typeof raw === 'object' ? (raw as any) : {}
  return { chats: readShare(value.chats), leads: readShare(value.leads) }
}

/** New settings from the Team page. Only people in the workspace who can reply may be picked. */
export function parseAutoAssign(raw: any, allowed: Set<string>): { settings: AutoAssignSettings } | { error: string } {
  const settings: AutoAssignSettings = { chats: { on: false, members: [] }, leads: { on: false, members: [] } }
  for (const kind of ['chats', 'leads'] as const) {
    const given = raw?.[kind] || {}
    const members = Array.isArray(given.members) ? [...new Set(given.members.filter(isUuid) as string[])] : []
    const outsider = members.find((id) => !allowed.has(id))
    if (outsider) return { error: 'Pick people from your team who can reply to customers.' }
    if (members.length > MAX_SHARE_MEMBERS) return { error: `Pick up to ${MAX_SHARE_MEMBERS} people.` }
    const on = given.on === true
    if (on && members.length === 0) return { error: `Pick at least one person to get new ${kind === 'chats' ? 'chats' : 'leads'}.` }
    settings[kind] = { on, members }
  }
  return { settings }
}

/**
 * Whose turn it is: the next person in the list who is still on the team, starting at `turn`. Returns the person and
 * the turn to save next, or null when nobody in the list can take it.
 */
export function nextInTurn(members: string[], turn: number, available: Set<string>): { member: string; next: number } | null {
  const list = members.filter((id) => available.has(id))
  if (list.length === 0) return null
  const start = Math.max(0, Math.floor(Number(turn) || 0))
  // The turn counts every hand-out, so a person taken off the list does not shift everyone's turn
  const member = list[start % list.length]
  return { member, next: start + 1 }
}

/** Plain words for the Team page: "New chats go to Asha, Ravi and Kiran in turn." */
export function shareSentence(kind: ShareKind, setting: ShareSetting, names: Map<string, string>): string {
  if (!setting.on) return kind === 'chats' ? 'New chats wait for someone to pick them up.' : 'New leads wait for someone to pick them up.'
  const people = setting.members.map((id) => names.get(id) || 'a teammate')
  const list = people.length <= 1 ? people.join('') : `${people.slice(0, -1).join(', ')} and ${people[people.length - 1]}`
  return `New ${kind} go to ${list}${people.length > 1 ? ' in turn' : ''}.`
}

// ── Database ─────────────────────────────────────────────────────────────────

/** supabase/migrations/20261217_team_access.sql word for word. */
export const TEAM_ACCESS_SQL = `-- Team access (owner, 29 Nov 2026): chats and leads apart for each person, and new chats / leads shared out in turn.
-- Empty see_all_chats / see_all_leads = the older single see_all switch. Safe to run more than once.
ALTER TABLE users ADD COLUMN IF NOT EXISTS see_all_chats BOOLEAN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS see_all_leads BOOLEAN;

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS auto_assign JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS auto_assign_chat_turn BIGINT NOT NULL DEFAULT 0;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS auto_assign_lead_turn BIGINT NOT NULL DEFAULT 0;

NOTIFY pgrst, 'reload schema';
`

export const TEAM_ACCESS_LOCK = 724519044
export const teamAccessSchemaSetup = createAutoSetup('Team access', (connectionString) => runMigrationSql(connectionString, TEAM_ACCESS_SQL, TEAM_ACCESS_LOCK))

const MISSING = /see_all_chats|see_all_leads|auto_assign/

/** Run a step that needs the new columns; on a missing column they are added and the step runs again. */
export async function withTeamAccessSchema<T extends { error?: any }>(step: () => PromiseLike<T>, setup: { ensure: () => Promise<boolean> } = teamAccessSchemaSetup): Promise<T> {
  let result = await step()
  if (!isMissingSchemaError(result?.error, MISSING)) return result
  if (!(await setup.ensure())) return result
  result = await step()
  for (let attempt = 1; attempt < 4 && isMissingSchemaError(result?.error, MISSING); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
    result = await step()
  }
  return result
}

/** People who can take customer work: on the team and not view-only. */
export async function replyingTeam(db: any, organizationId: string): Promise<Map<string, string>> {
  const { data } = await db.from('users').select('*').eq('organization_id', organizationId)
  const team = new Map<string, string>()
  for (const row of data || []) {
    const role = String(row.role || '').toLowerCase().replace(/[^a-z]/g, '')
    if (role === 'viewer' || row.read_only === true) continue
    team.set(row.id, String(row.full_name || row.email || 'Teammate'))
  }
  return team
}

const TURN_COLUMN: Record<ShareKind, string> = { chats: 'auto_assign_chat_turn', leads: 'auto_assign_lead_turn' }

/**
 * The next person for a new chat or lead, or null when sharing is off or nobody can take it. The turn moves with
 * compare-and-set (tried a few times when two arrive together).
 */
export async function nextPerson(db: any, organizationId: string, kind: ShareKind): Promise<string | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: org } = await db.from('organizations').select('*').eq('id', organizationId).maybeSingle()
    const setting = readAutoAssign(org?.auto_assign)[kind]
    if (!org || !setting.on) return null
    const turn = Number(org[TURN_COLUMN[kind]]) || 0
    const pick = nextInTurn(setting.members, turn, new Set((await replyingTeam(db, organizationId)).keys()))
    if (!pick) return null
    const { data: moved, error } = await db.from('organizations').update({ [TURN_COLUMN[kind]]: pick.next }).eq('id', organizationId).eq(TURN_COLUMN[kind], turn).select('id')
    if (error) return null
    if (Array.isArray(moved) ? moved.length > 0 : Boolean(moved)) return pick.member
  }
  return null
}

/** Who already looks after this customer: the owner of their open deal (for a new chat). */
async function dealOwnerOf(db: any, organizationId: string, contactId: string | null | undefined): Promise<string | null> {
  if (!contactId) return null
  const { data } = await db.from('leads').select('assigned_to').eq('organization_id', organizationId).eq('contact_id', contactId).eq('status', 'active').not('assigned_to', 'is', null).limit(1)
  return data?.[0]?.assigned_to || null
}

/** Who has this customer's chat (for a new deal). */
export async function chatOwnerOf(db: any, organizationId: string, contactId: string | null | undefined): Promise<string | null> {
  if (!contactId) return null
  const { data } = await db.from('conversations').select('assigned_to').eq('organization_id', organizationId).eq('contact_id', contactId).not('assigned_to', 'is', null).limit(1)
  return data?.[0]?.assigned_to || null
}

/**
 * A new chat with nobody on it gets a person: the owner of the customer's open deal, else the next in turn when the
 * business shares chats. Never changes a chat that already has someone. Returns who got it (or null).
 */
export async function shareNewChat(db: any, organizationId: string, conversation: { id: string; contact_id?: string | null; assigned_to?: string | null }): Promise<string | null> {
  if (!conversation?.id || conversation.assigned_to) return conversation?.assigned_to || null
  try {
    const { data: org } = await db.from('organizations').select('*').eq('id', organizationId).maybeSingle()
    if (!readAutoAssign(org?.auto_assign).chats.on) return null
    const person = (await dealOwnerOf(db, organizationId, conversation.contact_id)) || (await nextPerson(db, organizationId, 'chats'))
    if (!person) return null
    const { data } = await db.from('conversations').update({ assigned_to: person }).eq('id', conversation.id).is('assigned_to', null).select('id')
    return (Array.isArray(data) ? data.length > 0 : Boolean(data)) ? person : null
  } catch (error: any) {
    console.error('[Team] Could not share a new chat:', error?.message)
    return null
  }
}

/**
 * The person for a new deal nobody picked (made by the system: flows, the AI, the public API): whoever has the
 * customer's chat, else the next in turn when the business shares leads.
 */
export async function personForNewLead(db: any, organizationId: string, contactId: string | null | undefined): Promise<string | null> {
  try {
    const { data: org } = await db.from('organizations').select('*').eq('id', organizationId).maybeSingle()
    if (!readAutoAssign(org?.auto_assign).leads.on) return null
    const team = await replyingTeam(db, organizationId)
    const chatOwner = await chatOwnerOf(db, organizationId, contactId)
    if (chatOwner && team.has(chatOwner)) return chatOwner
    return await nextPerson(db, organizationId, 'leads')
  } catch (error: any) {
    console.error('[Team] Could not pick a person for a new lead:', error?.message)
    return null
  }
}
