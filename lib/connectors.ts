/**
 * Use-case connectors: industry apps a workspace switches on from the Connectors page.
 * E-commerce uses organizations.enable_commerce (on unless switched off); Front Desk is listed in
 * organizations.enabled_connectors. Safe for the browser: no server imports.
 *
 * Sales Pipeline is an add-on (owner, 30 Nov 2026: "it need to be under plugin if enable only need to show"): off until
 * an admin switches it on ('pipeline' in enabled_connectors, enable_pipeline kept in step), and it works next to
 * Front Desk or E-commerce. A workspace whose only connector was the pipeline before keeps it.
 */

export type ConnectorKey = 'ecommerce' | 'salon' | 'pipeline'

/** Connectors that are on unless a workspace switches them off */
const ON_BY_DEFAULT: ConnectorKey[] = ['ecommerce']

/** Add-ons work next to the one main connector (Front Desk or E-commerce) instead of replacing it. */
export const ADD_ON_CONNECTORS: ConnectorKey[] = ['pipeline']
export const isAddOn = (key: ConnectorKey) => ADD_ON_CONNECTORS.includes(key)

/** Consular Helpdesk (lib/workspace-modules.ts, same rule) always kept its Sales Pipeline. */
const consular = (organization: Record<string, any>) => {
  if (/consular/i.test(`${organization.name || ''} ${organization.slug || ''}`)) return true
  const has = (v: unknown) => String(v ?? '').trim().length > 0
  const twilio = organization.twilio_connected === true || (has(organization.twilio_account_sid) && has(organization.twilio_auth_token))
  return (organization.whatsapp_provider || 'twilio') === 'twilio' && twilio
}

export interface ConnectorDefinition {
  key: ConnectorKey
  name: string
  tagline: string
  points: string[]
  href: string
  menuLabel: string
}

export const CONNECTORS: ConnectorDefinition[] = [
  {
    key: 'salon',
    name: 'Front Desk',
    tagline: 'Bookings, billing and reviews for any business that takes appointments: salons, clinics, studios, service centres.',
    points: [
      'Bookings and walk-in bills in a few taps',
      'Starter kits for salons, clinics, gyms and repair shops',
      'GST invoices sent on WhatsApp in one tap',
      'Bookings and reviews from WhatsApp',
    ],
    href: '/dashboard/front-desk',
    menuLabel: 'Front Desk',
  },
  {
    key: 'ecommerce',
    name: 'E-commerce',
    tagline: 'Sell from your WhatsApp catalog with cart, payments and orders.',
    points: [
      'Your product catalog inside WhatsApp',
      'UPI and card payments, or cash on delivery',
      'Orders and delivery updates in one place',
      'AI shopping assistant answers buyers',
    ],
    href: '/dashboard/commerce',
    menuLabel: 'Commerce',
  },
  {
    key: 'pipeline',
    name: 'Sales Pipeline',
    tagline: 'Track every deal from first message to won. Works next to Front Desk or E-commerce.',
    points: [
      'A board of deals by stage: drag to move',
      'Products and quotes on a deal, sent on WhatsApp',
      'Tasks and follow-ups with reminders',
      'Won, lost and win rate by salesperson and source',
    ],
    href: '/dashboard/leads',
    menuLabel: 'Sales Pipeline',
  },
]

export function connectorDefinition(key: string): ConnectorDefinition | null {
  return CONNECTORS.find((connector) => connector.key === key) || null
}

/** Whether a workspace has a connector switched on. */
export function isConnectorOn(organization: Record<string, any> | null | undefined, key: ConnectorKey): boolean {
  if (!organization) return false
  if (key === 'ecommerce') return organization.enable_commerce !== false
  const list: string[] = Array.isArray(organization.enabled_connectors) ? organization.enabled_connectors : []
  if (key === 'pipeline') {
    if (organization.enable_pipeline === false) return false
    if (list.includes('pipeline') || consular(organization)) return true
    // Before it was an add-on it was on unless switched off, and used only when Front Desk and E-commerce were both off:
    // those workspaces keep it; everyone else switches it on in Connectors
    return organization.enable_commerce === false && !list.includes('salon')
  }
  return list.includes(key)
}

/** The enabled_connectors list after switching one connector on or off (no duplicates, known keys only). */
export function withConnector(current: unknown, key: ConnectorKey, enabled: boolean): string[] {
  const known = new Set<string>(CONNECTORS.map((connector) => connector.key).filter((k) => !ON_BY_DEFAULT.includes(k)))
  const list = (Array.isArray(current) ? current : []).map(String).filter((k) => known.has(k))
  const set = new Set(list)
  if (enabled && known.has(key)) set.add(key)
  else set.delete(key)
  return [...set].sort()
}
