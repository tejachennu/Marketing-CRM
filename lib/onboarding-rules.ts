/**
 * The welcome for new sign-ups: the choices, the saved state and who sees what (browser-safe, no imports). The
 * saving and the sales deal are in lib/onboarding.ts.
 */

export const SETUP_TIMES = [
  { id: 'morning', label: 'Morning', hint: '9 am – 12 pm' },
  { id: 'afternoon', label: 'Afternoon', hint: '12 – 4 pm' },
  { id: 'evening', label: 'Evening', hint: '4 – 8 pm' },
  { id: 'any', label: 'Any time', hint: '' },
] as const
export type SetupTime = (typeof SETUP_TIMES)[number]['id']

export const SETUP_TOPICS = [
  { id: 'whatsapp', label: 'Connect our WhatsApp number' },
  { id: 'catalog', label: 'Add our services or products' },
  { id: 'ai', label: 'Teach the AI about our business' },
  { id: 'website', label: 'Our website or online store' },
  { id: 'team', label: 'Add our team' },
  { id: 'ads', label: 'Ads and social media' },
] as const
export type SetupTopic = (typeof SETUP_TOPICS)[number]['id']

export const SETUP_LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'te', label: 'తెలుగు' },
  { id: 'hi', label: 'हिंदी' },
] as const
export type SetupLanguage = (typeof SETUP_LANGUAGES)[number]['id']
const LANGUAGE_NAMES: Record<SetupLanguage, string> = { en: 'English', te: 'Telugu', hi: 'Hindi' }

export interface SetupCall {
  at: string
  by: string | null
  phone: string
  time: SetupTime
  topics: SetupTopic[]
  language: SetupLanguage
  note: string | null
  leadId: string | null
}

export interface OnboardingState {
  setupCall: SetupCall | null
  setupCallSkipped: { at: string; by: string | null } | null
  tourSeen: Record<string, string>
}

/** New for this many days: the welcome shows to people who joined in that time. */
export const NEW_FOR_DAYS = 14

const isTime = (v: unknown): v is SetupTime => SETUP_TIMES.some((t) => t.id === v)
const isTopic = (v: unknown): v is SetupTopic => SETUP_TOPICS.some((t) => t.id === v)
const isLanguage = (v: unknown): v is SetupLanguage => SETUP_LANGUAGES.some((l) => l.id === v)
const isoOrNull = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null)

/** The saved state, cleaned (anything odd is left out). */
export function readOnboarding(raw: unknown): OnboardingState {
  const value = raw && typeof raw === 'object' ? (raw as any) : {}
  const call = value.setupCall && typeof value.setupCall === 'object' ? value.setupCall : null
  const tourSeen: Record<string, string> = {}
  if (value.tourSeen && typeof value.tourSeen === 'object') {
    for (const [id, at] of Object.entries(value.tourSeen)) if (/^[0-9a-f-]{36}$/i.test(id) && isoOrNull(at)) tourSeen[id] = at as string
  }
  return {
    setupCall: call && isoOrNull(call.at) && typeof call.phone === 'string'
      ? {
          at: call.at, by: typeof call.by === 'string' ? call.by : null, phone: call.phone,
          time: isTime(call.time) ? call.time : 'any', topics: Array.isArray(call.topics) ? call.topics.filter(isTopic) : [],
          language: isLanguage(call.language) ? call.language : 'en', note: typeof call.note === 'string' ? call.note : null,
          leadId: typeof call.leadId === 'string' ? call.leadId : null,
        }
      : null,
    setupCallSkipped: value.setupCallSkipped && isoOrNull(value.setupCallSkipped.at) ? { at: value.setupCallSkipped.at, by: typeof value.setupCallSkipped.by === 'string' ? value.setupCallSkipped.by : null } : null,
    tourSeen,
  }
}

const withinDays = (iso: string | null | undefined, days: number, now: number) => {
  const at = iso ? Date.parse(iso) : NaN
  return Number.isFinite(at) && now - at <= days * 86_400_000
}

/**
 * What the welcome shows this person: the setup call question (owners and admins of a new workspace that has not
 * answered it) and the tour (people who joined in the last two weeks and have not seen it).
 */
export function welcomeFor(input: { state: OnboardingState; userId: string; userCreatedAt?: string | null; orgCreatedAt?: string | null; canManage: boolean; staffAccount?: boolean; now?: number }): { setupCall: boolean; tour: boolean } {
  const now = input.now ?? Date.now()
  if (input.staffAccount) return { setupCall: false, tour: false }
  const newWorkspace = withinDays(input.orgCreatedAt, NEW_FOR_DAYS, now)
  const newPerson = withinDays(input.userCreatedAt || input.orgCreatedAt, NEW_FOR_DAYS, now)
  return {
    setupCall: input.canManage && newWorkspace && !input.state.setupCall && !input.state.setupCallSkipped,
    tour: newPerson && !input.state.tourSeen[input.userId],
  }
}

const timeWords = (time: SetupTime) => (time === 'any' ? 'soon' : `in the ${time}`)

/** "+91 98765 43210" for an Indian mobile, else the number as saved. */
export function showCallPhone(phone: string): string {
  const m = /^\+91([6-9]\d{4})(\d{5})$/.exec(phone)
  return m ? `+91 ${m[1]} ${m[2]}` : phone
}

/** "Our team will call you on +91 98765 43210 in the evening, in Telugu." */
export function setupCallSentence(call: Pick<SetupCall, 'phone' | 'time' | 'language'>): string {
  const lang = call.language === 'en' ? '' : `, in ${LANGUAGE_NAMES[call.language]}`
  return `Our team will call you on ${showCallPhone(call.phone)} ${timeWords(call.time)}${lang}.`
}

/** The notes on the sales deal: who, what they want help with, when to call. */
export function setupCallNotes(input: { business: string; person: string; email: string | null; plan: string; connector: string | null; workspaceId: string; call: Pick<SetupCall, 'phone' | 'time' | 'topics' | 'language' | 'note'> }): string {
  const time = SETUP_TIMES.find((t) => t.id === input.call.time)!
  const lines = [
    'Asked for a setup call after signing up',
    `Business: ${input.business}`,
    `Person: ${input.person}${input.email ? ` (${input.email})` : ''}`,
    `Call: ${input.call.phone}, ${time.label}${time.hint ? ` (${time.hint})` : ''}, in ${LANGUAGE_NAMES[input.call.language]}`,
    `Plan: ${input.plan}${input.connector ? ` · ${input.connector}` : ''}`,
  ]
  if (input.call.topics.length) lines.push(`Help with: ${input.call.topics.map((id) => SETUP_TOPICS.find((t) => t.id === id)!.label).join(', ')}`)
  if (input.call.note) lines.push(`Note: ${input.call.note}`)
  lines.push(`Workspace id: ${input.workspaceId}`)
  return lines.join('\n')
}
