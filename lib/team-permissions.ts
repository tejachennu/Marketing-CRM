/**
 * What each teammate may do inside the connectors (owner, 30 Nov 2026: "team management perfect ... how access should be,
 * which pages to give access"). Browser-safe: no server imports, so the website, the server and the tests share it.
 *
 * Roles stay as they are (lib/rbac.ts): Admin and Manager can do everything here, a Viewer only looks. An Agent gets
 * the defaults below, and an admin or manager can switch each one on or off for that person (Team → the person →
 * "What they can do"). The switches are kept in `users.access` (JSONB {key: true|false}); a key that is not there uses
 * the default, so new switches never need a data change.
 */
import { isManager, isReadOnly, isViewer, type RoleSubject } from './rbac'

export type AccessConnector = 'pipeline' | 'salon' | 'ecommerce'

export type AccessKey =
  // Sales Pipeline
  | 'leads_assign'
  | 'leads_delete'
  | 'leads_setup'
  // Front Desk
  | 'desk_discount'
  | 'desk_cancel_bill'
  | 'desk_team'
  | 'desk_setup'
  // E-commerce
  | 'shop_products'
  | 'shop_refunds'
  | 'shop_reports'
  | 'shop_setup'

export interface AccessSwitch {
  key: AccessKey
  connector: AccessConnector
  /** Short words for the switch */
  label: string
  /** One plain sentence under it */
  help: string
  /** What an Agent gets when nobody has set this switch */
  agentDefault: boolean
  /** 'view' = only looks at something (a Viewer has it); 'change' = changes something (never for Viewers or read-only agents) */
  kind: 'view' | 'change'
}

export const ACCESS_SWITCHES: AccessSwitch[] = [
  { key: 'leads_assign', connector: 'pipeline', label: 'Give deals to teammates', help: 'Hand a deal to someone else in the team.', agentDefault: false, kind: 'change' },
  { key: 'leads_delete', connector: 'pipeline', label: 'Delete deals', help: 'Remove a deal for good. Without this they can still mark it lost.', agentDefault: false, kind: 'change' },
  { key: 'leads_setup', connector: 'pipeline', label: 'Change stages and pipeline settings', help: 'Add, rename or remove stages, and turn new chats into deals.', agentDefault: false, kind: 'change' },

  { key: 'desk_discount', connector: 'salon', label: 'Give discounts on bills', help: 'Take money off a bill at the counter.', agentDefault: true, kind: 'change' },
  { key: 'desk_cancel_bill', connector: 'salon', label: 'Cancel bills', help: 'Cancel a bill that was already made.', agentDefault: false, kind: 'change' },
  { key: 'desk_team', connector: 'salon', label: 'Team numbers and attendance', help: 'See each person’s sales and commission, and mark attendance.', agentDefault: false, kind: 'view' },
  { key: 'desk_setup', connector: 'salon', label: 'Change Front Desk setup', help: 'Services, prices, team list, hours, membership plans, website and messages.', agentDefault: false, kind: 'change' },

  { key: 'shop_products', connector: 'ecommerce', label: 'Add and change products', help: 'Products, prices, stock, options and spreadsheet upload.', agentDefault: false, kind: 'change' },
  { key: 'shop_refunds', connector: 'ecommerce', label: 'Returns and refunds', help: 'Accept or decline returns and send money back.', agentDefault: false, kind: 'change' },
  { key: 'shop_reports', connector: 'ecommerce', label: 'Shop reports', help: 'Sales, customers and visits.', agentDefault: false, kind: 'view' },
  { key: 'shop_setup', connector: 'ecommerce', label: 'Change store setup', help: 'Website, offers, delivery partners, invoices and WhatsApp messages.', agentDefault: false, kind: 'change' },
]

const SWITCH = new Map(ACCESS_SWITCHES.map((item) => [item.key, item]))

export function isAccessKey(value: unknown): value is AccessKey {
  return typeof value === 'string' && SWITCH.has(value as AccessKey)
}

export type AccessSubject = (NonNullable<RoleSubject> & { access?: unknown }) | null | undefined

/** The switches someone set for this person (only true / false for known keys; anything else is dropped) */
export function readAccess(raw: unknown): Partial<Record<AccessKey, boolean>> {
  let value: unknown = raw
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return {} }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Partial<Record<AccessKey, boolean>> = {}
  for (const [key, on] of Object.entries(value as Record<string, unknown>)) {
    if (isAccessKey(key) && typeof on === 'boolean') out[key] = on
  }
  return out
}

/** May this person do `key`? Admins and managers always; Viewers only look; read-only agents change nothing. */
export function hasAccess(user: AccessSubject, key: AccessKey): boolean {
  if (!user) return false
  const item = SWITCH.get(key)
  if (!item) return false
  if (isManager(user)) return true
  if (isViewer(user)) return item.kind === 'view'
  if (item.kind === 'change' && isReadOnly(user)) return false
  const own = readAccess(user.access)[key]
  return typeof own === 'boolean' ? own : item.agentDefault
}

/** Every switch for this person, for the screens (website and app) to show only what works */
export function accessOf(user: AccessSubject): Record<AccessKey, boolean> {
  const out = {} as Record<AccessKey, boolean>
  for (const item of ACCESS_SWITCHES) out[item.key] = hasAccess(user, item.key)
  return out
}

/** Can an admin or manager change this switch for this person? (Only agents have switches.) */
export function switchable(user: AccessSubject): boolean {
  return Boolean(user) && !isManager(user) && !isViewer(user)
}

const DENIED: Record<AccessKey, string> = {
  leads_assign: 'Only admins, managers and people allowed to give deals can give a deal to someone else.',
  leads_delete: 'You cannot delete deals. Mark it lost instead, or ask a manager.',
  leads_setup: 'Only admins, managers and people allowed to change the pipeline can do this.',
  desk_discount: 'You cannot give discounts. Ask a manager to allow it in Team.',
  desk_cancel_bill: 'You cannot cancel bills. Ask a manager.',
  desk_team: 'Team numbers and attendance are for managers. Ask a manager to allow it in Team.',
  desk_setup: 'Only admins, managers and people allowed to change the Front Desk setup can do this.',
  shop_products: 'You cannot add or change products. Ask a manager to allow it in Team.',
  shop_refunds: 'Returns and refunds are for managers. Ask a manager to allow it in Team.',
  shop_reports: 'Shop reports are for managers. Ask a manager to allow it in Team.',
  shop_setup: 'Only admins, managers and people allowed to change the store setup can do this.',
}

/** The sentence to show when `key` is refused */
export function accessDenied(key: AccessKey): string {
  return DENIED[key]
}

/**
 * Pure: check and clean a change to a person's switches ({key: true|false|null}; null = back to the default).
 * Returns the new stored value, or why it cannot be saved.
 */
export function applyAccessChange(current: unknown, change: unknown): { access: Partial<Record<AccessKey, boolean>> } | { error: string } {
  if (!change || typeof change !== 'object' || Array.isArray(change)) return { error: 'Send the switches to change.' }
  const next = { ...readAccess(current) }
  const entries = Object.entries(change as Record<string, unknown>)
  if (!entries.length) return { error: 'Send the switches to change.' }
  for (const [key, on] of entries) {
    if (!isAccessKey(key)) return { error: `Unknown switch: ${key}` }
    if (on === null) delete next[key]
    else if (typeof on === 'boolean') next[key] = on
    else return { error: 'Each switch must be on or off.' }
  }
  return { access: next }
}

/** The switches of one connector, for the Team page and the app */
export function switchesFor(connector: AccessConnector): AccessSwitch[] {
  return ACCESS_SWITCHES.filter((item) => item.connector === connector)
}

export const CONNECTOR_TEAM_TITLES: Record<AccessConnector, string> = {
  pipeline: 'Sales Pipeline',
  salon: 'Front Desk',
  ecommerce: 'E-commerce',
}

export const TEAM_PERMISSIONS_SQL = `-- What each agent may do in the connectors (owner, 30 Nov 2026). Keys: lib/team-permissions.ts.
ALTER TABLE users ADD COLUMN IF NOT EXISTS access JSONB NOT NULL DEFAULT '{}'::jsonb;
`

export const TEAM_PERMISSIONS_LOCK = 724519048
