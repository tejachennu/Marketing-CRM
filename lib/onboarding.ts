/**
 * The welcome for new sign-ups (owner, 30 Nov 2026: "for new users who signup ask them for connect sales they will
 * contact you for the setup and for them explain about our project features after login").
 *
 * After signing up, the owner is asked whether our team should call to set everything up (their WhatsApp number,
 * services or products, the AI, the website...). A yes becomes a contact and a deal in WAMA CRM's own sales workspace
 * (like the website's demo requests, `lib/demo-requests.ts`), with a phone pop-up for that team and an email to the
 * super admins. Then everyone new gets a short tour of what the product does, picked for the plan and connector.
 *
 * Kept in `organizations.onboarding` {setupCall, setupCallSkipped, tourSeen: {userId: when}} (lock 724519047,
 * migration 20261220_onboarding.sql).
 */

import { createAutoSetup, isMissingSchemaError, runMigrationSql } from './schema-setup'
import { normalizeDemoPhone } from './demo-requests'
import { readOnboarding, SETUP_LANGUAGES, SETUP_TIMES, SETUP_TOPICS, type OnboardingState, type SetupCall, type SetupLanguage, type SetupTime, type SetupTopic } from './onboarding-rules'

export * from './onboarding-rules'

/** What the person asked for, or why it cannot be sent. */
export function cleanSetupCall(body: any): { value: Pick<SetupCall, 'phone' | 'time' | 'topics' | 'language' | 'note'> } | { error: string; field: string } {
  const phone = normalizeDemoPhone(body?.phone)
  if (!phone) return { error: 'Enter the mobile number our team should call, like 98765 43210.', field: 'phone' }
  const topics = Array.isArray(body?.topics) ? [...new Set((body.topics as unknown[]).filter((t): t is SetupTopic => SETUP_TOPICS.some((x) => x.id === t)))] : []
  const note = String(body?.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null
  return { value: { phone, time: SETUP_TIMES.some((t) => t.id === body?.time) ? (body.time as SetupTime) : 'any', topics, language: SETUP_LANGUAGES.some((l) => l.id === body?.language) ? (body.language as SetupLanguage) : 'en', note } }
}

// ── Saving ───────────────────────────────────────────────────────────────────

/** supabase/migrations/20261220_onboarding.sql word for word. */
export const ONBOARDING_SQL = `-- The welcome for new sign-ups (owner, 30 Nov 2026): the setup call they asked for (or not), and who saw the tour.
-- Safe to run more than once.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS onboarding JSONB NOT NULL DEFAULT '{}'::jsonb;

NOTIFY pgrst, 'reload schema';
`

export const ONBOARDING_LOCK = 724519047
export const onboardingSetup = createAutoSetup('Welcome', (connectionString) => runMigrationSql(connectionString, ONBOARDING_SQL, ONBOARDING_LOCK))

/** Change the saved state (read, change, write; the column is added the first time). */
export async function changeOnboarding(db: any, organizationId: string, change: (state: OnboardingState) => OnboardingState, setup: { ensure: () => Promise<boolean> } = onboardingSetup): Promise<OnboardingState> {
  const { data: org } = await db.from('organizations').select('*').eq('id', organizationId).maybeSingle()
  const next = change(readOnboarding(org?.onboarding))
  const write = () => db.from('organizations').update({ onboarding: next }).eq('id', organizationId)
  let result = await write()
  if (isMissingSchemaError(result.error, /onboarding/) && (await setup.ensure())) {
    result = await write()
    for (let attempt = 1; attempt < 4 && isMissingSchemaError(result.error, /onboarding/); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
      result = await write()
    }
  }
  if (result.error) throw new Error(isMissingSchemaError(result.error, /onboarding/) ? 'This could not be saved yet. Please try again in a minute.' : result.error.message)
  return next
}

/**
 * The setup call becomes a contact and a deal in our sales workspace, so the team calls them like any other lead.
 * Returns the deal's id (null when it could not be made; the request is still kept on the workspace).
 */
export async function setupCallLead(db: any, salesOrgId: string, input: { business: string; person: string; email: string | null; notes: string; phone: string }): Promise<string | null> {
  try {
    const tag = (existing: unknown) => [...new Set([...(Array.isArray(existing) ? existing : []), 'Setup call', 'Signed up'])]
    let { data: contact } = await db.from('contacts').select('id, email, tags').eq('organization_id', salesOrgId).eq('phone_number', input.phone).limit(1).maybeSingle()
    if (contact) {
      await db.from('contacts').update({ ...(contact.email || !input.email ? {} : { email: input.email }), tags: tag(contact.tags) }).eq('id', contact.id).eq('organization_id', salesOrgId)
    } else {
      const [first, ...rest] = (input.person || input.business).split(' ')
      const made = await db.from('contacts').insert({
        organization_id: salesOrgId, first_name: first, last_name: rest.join(' ') || null, email: input.email, company: input.business,
        phone_number: input.phone, whatsapp_number: `whatsapp:${input.phone}`, tags: tag([]),
      }).select('id').single()
      if (made.error) throw made.error
      contact = made.data
    }
    const { data: stages } = await db.from('pipeline_stages').select('id').eq('organization_id', salesOrgId).order('position').limit(1)
    const lead = await db.from('leads').insert({
      organization_id: salesOrgId, contact_id: contact.id, title: `Setup call: ${input.business}`.slice(0, 120), value: 0, status: 'active',
      priority: 'high', source: 'Sign-up', pipeline_stage_id: stages?.[0]?.id || null, notes: input.notes, last_activity_at: new Date().toISOString(),
    }).select('id').single()
    if (lead.error) throw lead.error
    return lead.data.id
  } catch (error: any) {
    console.error('[Welcome] The setup call deal could not be made:', error?.message || error)
    return null
  }
}
