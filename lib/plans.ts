/**
 * WAMA CRM plans: what each one costs and what it switches on. Safe for the browser (no server imports).
 *
 * - Starter (₹300): WAMA's own WhatsApp number sends booking and order messages for the business (no inbox).
 * - Business (₹999): the business's own WhatsApp number, the inbox, AI replies, campaigns, flows, tickets, team.
 * - Growth (₹1,499): Business + the business's own website (built by us) and Instagram.
 * - Growth + Content (₹2,499): Growth + 3 short videos and 2 designed posters a month made by our team.
 * - Pro 1 / 2 / 3: everything, with ads support and video campaigns. Ads on their own: "Contact sales" (not a plan).
 * (Owner, 28 Nov 2026, from the pricing sheet: ₹999 / ₹1,499 / ₹2,499, Ads contact sales; ₹300 and Pro kept.)
 * Exempt workspaces (the platform's own, Consular Helpdesk) have everything and no limits.
 * Super Admin can change any limit for one workspace (`plan_overrides`) without a deploy.
 */

import type { ConnectorKey } from './connectors'

export type PlanId = 'starter' | 'business' | 'growth' | 'content' | 'pro_1' | 'pro_2' | 'pro_3'

export interface PlanLimits {
  /** Inbox, AI replies, tickets, campaigns, templates, flow builder and the public API */
  messaging: boolean
  /** How many connectors may be on at once; Starter has Front Desk only */
  connectors: number
  /** Only these connectors (Starter: Front Desk). Empty = any. */
  connectorKeys: ConnectorKey[]
  /** Team members, null = no limit */
  team: number | null
  /** AI credit added with each monthly payment, in rupees */
  aiMonthly: number
  /** Magnetora's team runs the business's Google and Meta ads */
  ads: boolean
  /** Video campaigns made by Magnetora's team each month */
  videos: number
  /** Designed posters made by Magnetora's team each month */
  posters: number
  /** The business's own website (booking site / online store), its AI chat and online payments */
  website: boolean
  /** Instagram DMs, comments, auto replies and posting (needs `messaging` too) */
  instagram: boolean
}

export interface Plan {
  id: PlanId
  name: string
  /** Short line under the name */
  tagline: string
  amountPaise: number
  /** shared = WAMA's number sends booking messages; own = the business connects its WhatsApp */
  whatsapp: 'shared' | 'own'
  limits: PlanLimits
  /** What the plan includes, in plain words, for the pricing and billing pages */
  features: string[]
  /**
   * false = no longer offered (owner, 29 Nov 2026: "billing lo plans chala vunayi, only use our original plans"): not on
   * the pricing page, Billing or sign-up. A workspace already on it keeps it, and Super Admin can still set it.
   */
  offered?: boolean
}

export const PLAN_CURRENCY = 'INR'
export const PLAN_INTERVAL = 'monthly'
export const GST_PERCENT = 18

const MESSAGING_FEATURES = [
  'Your own WhatsApp number (connect Meta)',
  'Team inbox with AI replies in English, Telugu and Hindi',
  'Campaigns with every Meta template type',
  'Tickets, flow builder and WhatsApp forms',
]

export const PLANS: Plan[] = [
  {
    id: 'starter',
    name: 'Starter',
    tagline: 'Front Desk or E-commerce without connecting WhatsApp: bills, invoices and reports',
    amountPaise: 30_000,
    whatsapp: 'shared',
    // The website stays on Starter (its store orders are confirmed from WAMA's number), as before the new plans
    limits: { messaging: false, connectors: 1, connectorKeys: ['salon', 'ecommerce'], team: 3, aiMonthly: 0, ads: false, videos: 0, posters: 0, website: true, instagram: false },
    features: [
      'Front Desk or E-commerce: one at a time, switch any time',
      'Bills and GST invoices, shared as a link',
      'Sales, staff and order reports',
      'Booking and order confirmations from WAMA CRM\'s WhatsApp number',
      'WhatsApp messages at Meta\'s price, no extra charge',
      'Up to 3 team members',
    ],
  },
  {
    id: 'business',
    name: 'Business',
    tagline: 'Run your whole business from your phone',
    amountPaise: 99_900,
    whatsapp: 'own',
    limits: { messaging: true, connectors: 1, connectorKeys: [], team: 3, aiMonthly: 0, ads: false, videos: 0, posters: 0, website: false, instagram: false },
    features: [
      'Mobile app for Android and iPhone, and the web app',
      'WhatsApp inbox for your whole team (your own number)',
      'AI chatbot replies 24×7 in English, Telugu and Hindi',
      'AI learns from your website, PDFs and FAQs',
      'Campaigns: send offers to all your customers',
      'Flow builder for automatic replies',
      'Support tickets, so no customer is missed',
      'Team management: roles, staff attendance and leave',
      'Expenses and profit, with a monthly AI sales review',
      'GST bills and invoices sent on WhatsApp',
      'Up to 3 team members',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    tagline: 'Get found online and sell more',
    amountPaise: 149_900,
    whatsapp: 'own',
    limits: { messaging: true, connectors: 1, connectorKeys: [], team: 5, aiMonthly: 0, ads: false, videos: 0, posters: 0, website: true, instagram: true },
    features: [
      'Everything in Business, plus:',
      'We build your website for you: a booking site for your salon, clinic or gym, or an online store for your shop, boutique or café',
      'On our free address or your own domain',
      'AI chat on your website, day and night',
      'Online payments: UPI and cards',
      'Instagram DMs and comments in the same inbox',
      'Automatic replies to Instagram comments, and posting from the app',
      'Up to 5 team members',
    ],
  },
  {
    id: 'content',
    name: 'Growth + Content',
    tagline: 'We make your posts for you',
    amountPaise: 249_900,
    whatsapp: 'own',
    limits: { messaging: true, connectors: 1, connectorKeys: [], team: 5, aiMonthly: 0, ads: false, videos: 3, posters: 2, website: true, instagram: true },
    features: [
      'Everything in Growth, plus:',
      '3 short videos (reels) every month',
      '2 designed posters every month',
      'Made by our team, in your brand colours',
      'Ready for Instagram, Facebook and WhatsApp Status',
      'Priority support on WhatsApp',
    ],
  },
  {
    id: 'pro_1',
    offered: false,
    name: 'Pro 1',
    tagline: 'Everything, with ads and 2 video campaigns a month',
    amountPaise: 600_000,
    whatsapp: 'own',
    limits: { messaging: true, connectors: 1, connectorKeys: [], team: 10, aiMonthly: 500, ads: true, videos: 2, posters: 0, website: true, instagram: true },
    features: [...MESSAGING_FEATURES, 'Your website and Instagram', 'Any one connector, switch any time', '₹500 of AI credit every month', 'Ads support from our team', '2 video campaigns a month made by our team', 'Up to 10 team members'],
  },
  {
    id: 'pro_2',
    offered: false,
    name: 'Pro 2',
    tagline: 'Everything, with ads and 4 video campaigns a month',
    amountPaise: 900_000,
    whatsapp: 'own',
    limits: { messaging: true, connectors: 1, connectorKeys: [], team: 20, aiMonthly: 1000, ads: true, videos: 4, posters: 0, website: true, instagram: true },
    features: [...MESSAGING_FEATURES, 'Your website and Instagram', 'Any one connector, switch any time', '₹1,000 of AI credit every month', 'Ads support from our team', '4 video campaigns a month made by our team', 'Up to 20 team members'],
  },
  {
    id: 'pro_3',
    offered: false,
    name: 'Pro 3',
    tagline: 'Everything, with ads and 8 video campaigns a month',
    amountPaise: 1_200_000,
    whatsapp: 'own',
    limits: { messaging: true, connectors: 1, connectorKeys: [], team: null, aiMonthly: 1500, ads: true, videos: 8, posters: 0, website: true, instagram: true },
    features: [...MESSAGING_FEATURES, 'Your website and Instagram', 'Any one connector, switch any time', '₹1,500 of AI credit every month', 'Ads support from our team', '8 video campaigns a month made by our team', 'Unlimited team members'],
  },
]

/** The plan most businesses pick: marked on the pricing and billing pages. */
export const POPULAR_PLAN: PlanId = 'growth'

/** Ads on their own are priced for each business: the pricing page's last card says "Contact sales". */
export const ADS_OFFER = {
  name: 'Ads',
  tagline: 'We run your ads and bring you leads',
  features: [
    'Google and Meta ads (Facebook, Instagram)',
    'Plan, targeting and ad designs by our team',
    'Every lead lands in your WhatsApp inbox',
    'Monthly results report',
    'Ad budget paid separately to Google / Meta',
  ],
} as const

export const DEFAULT_PLAN: PlanId = 'growth'

/** No limits: exempt workspaces, and before billing is set up. */
/**
 * One connector at a time for every workspace and plan (owner, 22 Nov 2026: "only one connector ... no multiple
 * connectors"). Switching another one on switches the one that was on off; nothing is deleted.
 */
export const MAX_CONNECTORS = 1

export const UNLIMITED: PlanLimits = { messaging: true, connectors: MAX_CONNECTORS, connectorKeys: [], team: null, aiMonthly: 0, ads: false, videos: 0, posters: 0, website: true, instagram: true }

export function isPlanId(value: unknown): value is PlanId {
  return PLANS.some((plan) => plan.id === value)
}

/** The plans a business can choose: Starter, Business, Growth, Growth + Content (Ads is "Contact sales"). */
export const OFFERED_PLANS: Plan[] = PLANS.filter((plan) => plan.offered !== false)

/** A plan a business may pick for itself (sign-up, Billing); older plans only through Super Admin. */
export function isOfferedPlan(value: unknown): value is PlanId {
  return OFFERED_PLANS.some((plan) => plan.id === value)
}

/** The plan a billing row is on. The old single plan (`pro_monthly`, ₹3,000) is now Growth. */
export function planIdOf(value: unknown): PlanId {
  return isPlanId(value) ? value : DEFAULT_PLAN
}

export function getPlan(value: unknown): Plan {
  const id = planIdOf(value)
  return PLANS.find((plan) => plan.id === id)!
}

/** A plan's limits with Super Admin's changes for one workspace on top. Unknown or invalid overrides are ignored. */
export function limitsOf(planId: unknown, overrides?: Record<string, unknown> | null): PlanLimits {
  const limits: PlanLimits = { ...getPlan(planId).limits, connectorKeys: [...getPlan(planId).limits.connectorKeys] }
  const o = overrides && typeof overrides === 'object' ? overrides : {}
  if (typeof o.messaging === 'boolean') limits.messaging = o.messaging
  if (typeof o.ads === 'boolean') limits.ads = o.ads
  if (typeof o.website === 'boolean') limits.website = o.website
  if (typeof o.instagram === 'boolean') limits.instagram = o.instagram
  const whole = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null)
  if (whole(o.connectors) !== null) {
    limits.connectors = Math.min(MAX_CONNECTORS, whole(o.connectors)!)
    // A connector number from Super Admin opens every connector up to it
    limits.connectorKeys = []
  }
  if (o.team === null) limits.team = null
  else if (whole(o.team) !== null) limits.team = whole(o.team)
  if (whole(o.aiMonthly) !== null) limits.aiMonthly = whole(o.aiMonthly)!
  if (whole(o.videos) !== null) limits.videos = whole(o.videos)!
  if (whole(o.posters) !== null) limits.posters = whole(o.posters)!
  return limits
}

/** Features a plan may leave out. */
export type PlanFeature = 'inbox' | 'ai_replies' | 'tickets' | 'campaigns' | 'templates' | 'flows' | 'api' | 'instagram' | 'website'

export const FEATURE_NAMES: Record<PlanFeature, string> = {
  inbox: 'the WhatsApp inbox',
  ai_replies: 'AI replies',
  tickets: 'tickets',
  campaigns: 'campaigns',
  templates: 'WhatsApp templates',
  flows: 'the flow builder',
  api: 'the developer API',
  instagram: 'Instagram',
  website: 'your own website',
}

export function planAllows(limits: PlanLimits, feature: PlanFeature): boolean {
  // Instagram needs the inbox too; the website stands on its own; everything else comes with your own WhatsApp number
  if (feature === 'instagram') return limits.messaging && limits.instagram !== false
  if (feature === 'website') return limits.website !== false
  return feature in FEATURE_NAMES ? limits.messaging : true
}

/** Every feature and whether the plan has it, for the pages and the app. */
export function allowsMap(limits: PlanLimits): Record<PlanFeature, boolean> {
  return Object.fromEntries((Object.keys(FEATURE_NAMES) as PlanFeature[]).map((feature) => [feature, planAllows(limits, feature)])) as Record<PlanFeature, boolean>
}

/** The smallest plan that has a feature: Instagram and the website come with Growth, the rest with Business. */
export function planFor(feature: PlanFeature): Plan {
  return PLANS.find((plan) => plan.id !== 'starter' && planAllows(plan.limits, feature)) || getPlan(DEFAULT_PLAN)
}

/** Words for a refusal: "Your plan does not include Instagram. Upgrade to Growth or a bigger plan in Billing to use it." */
export function upgradeMessage(feature: PlanFeature): string {
  return `Your plan does not include ${FEATURE_NAMES[feature]}. Upgrade to ${planFor(feature).name} or a bigger plan in Billing to use it.`
}

/**
 * May this connector be switched on, given the ones already on? Switching off is always allowed.
 * Returns null when it may, or the reason in plain words.
 */
export function connectorBlockReason(limits: PlanLimits, alreadyOn: ConnectorKey[], key: ConnectorKey): string | null {
  if (limits.connectorKeys.length && !limits.connectorKeys.includes(key)) {
    const names: Record<ConnectorKey, string> = { salon: 'Front Desk', ecommerce: 'E-commerce', pipeline: 'Sales Pipeline' }
    return `Your plan includes ${limits.connectorKeys.map((k) => names[k]).join(' and ')} only. Upgrade to Business or a bigger plan in Billing to add this connector.`
  }
  if (limits.connectors < 1) return 'Your plan has no connectors. Choose a plan in Billing to add one.'
  // One connector at a time: switching this one on switches the other off (connectorSwitch), never a refusal
  void alreadyOn
  return null
}

/** Can one more person join the team? `current` counts everyone already in the workspace (and pending invites). */
export function teamBlockReason(limits: PlanLimits, current: number): string | null {
  if (limits.team === null || current < limits.team) return null
  return `Your plan includes up to ${limits.team} team members. Upgrade in Billing to add more people.`
}

/** Moving from one plan to another: up, down or the same. */
export function planDirection(from: unknown, to: unknown): 'up' | 'down' | 'same' {
  const a = getPlan(from).amountPaise
  const b = getPlan(to).amountPaise
  return b > a ? 'up' : b < a ? 'down' : 'same'
}

/**
 * What an upgrade costs now: the difference in monthly price for the days left in the paid month,
 * rounded to whole rupees (in paise). Nothing when the month is over or the plan is not bigger.
 */
export function upgradeDifferencePaise(from: unknown, to: unknown, periodEnd: string | null | undefined, now = Date.now(), periodDays = 30): number {
  const difference = getPlan(to).amountPaise - getPlan(from).amountPaise
  const end = periodEnd ? Date.parse(periodEnd) : NaN
  if (!(difference > 0) || !Number.isFinite(end) || end <= now) return 0
  const daysLeft = Math.min(periodDays, Math.ceil((end - now) / 86_400_000))
  return Math.round((difference * daysLeft) / periodDays / 100) * 100
}

/** "₹1,499" */
export function planPrice(plan: Plan): string {
  return `₹${(plan.amountPaise / 100).toLocaleString('en-IN')}`
}

/** The order the main connectors keep their place in when a plan allows fewer than are switched on. */
const CONNECTOR_PRIORITY: ConnectorKey[] = ['salon', 'ecommerce']

/** The plan includes this connector (Starter: Front Desk and E-commerce only). */
const planHasConnector = (limits: PlanLimits, key: ConnectorKey) => !limits.connectorKeys.length || limits.connectorKeys.includes(key)

/**
 * The connectors a workspace can use now: the one main connector switched on that its plan allows (E-commerce starts
 * switched on, so a one-connector plan keeps the first of Front Desk, E-commerce until the business picks), then the
 * Sales Pipeline add-on when it is on and the plan includes it (owner, 30 Nov 2026: it works next to either).
 */
export function activeConnectors(limits: PlanLimits, on: ConnectorKey[]): ConnectorKey[] {
  const main = CONNECTOR_PRIORITY.filter((key) => on.includes(key) && planHasConnector(limits, key))
    .slice(0, Math.max(0, Math.min(MAX_CONNECTORS, limits.connectors)))
  const addOns: ConnectorKey[] = on.includes('pipeline') && planHasConnector(limits, 'pipeline') && limits.connectors > 0 ? ['pipeline'] : []
  return [...main, ...addOns]
}

/** The main connector in use (Front Desk or E-commerce), else the pipeline when it is the only one. */
export function mainConnector(active: ConnectorKey[]): ConnectorKey | null {
  return active.find((key) => key !== 'pipeline') || (active.includes('pipeline') ? 'pipeline' : null)
}

/**
 * Switching a connector on: one at a time, so every other connector that is on is switched off (`switchOff`).
 * A connector the plan does not include at all (Starter: Front Desk only) is refused.
 */
export function connectorSwitch(limits: PlanLimits, alreadyOn: ConnectorKey[], key: ConnectorKey, swap?: boolean): { ok: true; switchOff: ConnectorKey[] } | { ok: false; reason: string; canSwap: boolean } {
  void swap // kept for older callers: switching is always a swap now
  const blocked = connectorBlockReason(limits, alreadyOn, key)
  if (blocked) return { ok: false, reason: blocked, canSwap: false }
  // The Sales Pipeline add-on switches nothing off; a main connector switches the other main one off (one at a time)
  if (key === 'pipeline') return { ok: true, switchOff: [] }
  return { ok: true, switchOff: alreadyOn.filter((on) => on !== key && on !== 'pipeline') }
}
