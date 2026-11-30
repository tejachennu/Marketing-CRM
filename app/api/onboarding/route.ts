import { after, NextRequest, NextResponse } from 'next/server'
import { getSuperAdminEmails, getSupabaseAdminClient, verifyOrgAccess } from '@/lib/api-auth-helper'
import { can, isSuperAdmin } from '@/lib/rbac'
import { isUuid } from '@/lib/record-visibility'
import { billingLimits, getBilling } from '@/lib/billing'
import { activeConnectors, getPlan, mainConnector } from '@/lib/plans'
import { CONNECTORS, isConnectorOn } from '@/lib/connectors'
import { demoRequestsOrgId } from '@/lib/demo-requests'
import { sendPush } from '@/lib/push'
import { sendEmail } from '@/lib/email'
import { changeOnboarding, cleanSetupCall, readOnboarding, setupCallLead, setupCallNotes, setupCallSentence, welcomeFor } from '@/lib/onboarding'

// The welcome for new sign-ups (lib/onboarding.ts). GET: what to show this person. POST: action 'setup_call' (our team
// calls them to set it up), 'skip_call' (they set it up themselves), 'tour_seen'.

export const runtime = 'nodejs'

const CONNECTOR_NAMES: Record<string, string> = { salon: 'Front Desk', ecommerce: 'E-commerce', pipeline: 'Sales Pipeline' }

async function context(db: any, orgId: string) {
  const { data: org } = await db.from('organizations').select('*').eq('id', orgId).maybeSingle()
  const billing = await getBilling(db, orgId).catch(() => null)
  const limits = billingLimits(billing)
  const plan = getPlan(billing?.plan)
  const on = CONNECTORS.map((c) => c.key).filter((key) => org && isConnectorOn(org, key))
  const active = activeConnectors(limits, on)
  return { org, billing, limits, plan, connector: mainConnector(active), pipeline: active.includes('pipeline') }
}

export async function GET(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId')
  const auth = await verifyOrgAccess(request, orgId)
  if (!auth.authorized) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const db = getSupabaseAdminClient()
  const { org, billing, limits, plan, connector, pipeline } = await context(db, orgId!)
  if (!org) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })
  const state = readOnboarding(org.onboarding)
  const { data: me } = await db.from('users').select('*').eq('id', auth.user.id).maybeSingle()
  const show = welcomeFor({
    state, userId: auth.user.id, userCreatedAt: me?.created_at, orgCreatedAt: org.created_at,
    canManage: can(auth.user, 'settings.manage') && billing?.billing_exempt !== true, staffAccount: isSuperAdmin(auth.user),
  })
  return NextResponse.json({
    success: true,
    show,
    business: org.name || '',
    person: me?.full_name || '',
    phone: org.contact_phone || null,
    canManage: can(auth.user, 'settings.manage'),
    setupCall: state.setupCall ? { ...state.setupCall, sentence: setupCallSentence(state.setupCall) } : null,
    setupCallSkipped: Boolean(state.setupCallSkipped),
    plan: { id: plan.id, name: plan.name, ownWhatsApp: limits.messaging !== false, website: limits.website !== false, instagram: limits.instagram !== false },
    connector,
    pipeline,
    whatsappConnected: Boolean(org.whatsapp_phone_number_id || org.twilio_account_sid),
  })
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const orgId = body?.organizationId
  if (!isUuid(orgId)) return NextResponse.json({ error: 'Missing organizationId' }, { status: 400 })
  const auth = await verifyOrgAccess(request, orgId)
  if (!auth.authorized) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const db = getSupabaseAdminClient()
  const now = new Date().toISOString()
  const userId = auth.user.id

  try {
    if (body.action === 'tour_seen') {
      await changeOnboarding(db, orgId, (state) => ({ ...state, tourSeen: { ...state.tourSeen, [userId]: now } }))
      return NextResponse.json({ success: true })
    }

    // Asking for (or skipping) the setup call is for the owner and admins
    if (!can(auth.user, 'settings.manage')) return NextResponse.json({ error: 'Ask the owner of your workspace to request setup help.' }, { status: 403 })

    if (body.action === 'skip_call') {
      await changeOnboarding(db, orgId, (state) => ({ ...state, setupCallSkipped: { at: now, by: userId } }))
      return NextResponse.json({ success: true })
    }

    if (body.action !== 'setup_call') return NextResponse.json({ error: 'Nothing to do.' }, { status: 400 })
    const parsed = cleanSetupCall(body)
    if ('error' in parsed) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 })

    const { org, plan, connector } = await context(db, orgId)
    if (!org) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })
    const before = readOnboarding(org.onboarding).setupCall
    // Asked in the last day already: the team has it (no second deal), only the details change
    const recent = before && Date.now() - Date.parse(before.at) < 86_400_000
    const { data: me } = await db.from('users').select('*').eq('id', userId).maybeSingle()
    const person = String(me?.full_name || auth.user.email || '').trim()
    const notes = setupCallNotes({ business: org.name || 'A new business', person, email: auth.user.email || null, plan: plan.name, connector: connector ? CONNECTOR_NAMES[connector] : null, workspaceId: orgId, call: parsed.value })
    const salesOrg = demoRequestsOrgId()
    const leadId = recent ? before!.leadId : await setupCallLead(db, salesOrg, { business: org.name || 'A new business', person, email: auth.user.email || null, notes, phone: parsed.value.phone })
    if (recent && before?.leadId) {
      await db.from('lead_activities').insert({ organization_id: salesOrg, lead_id: before.leadId, user_id: null, activity_type: 'note', content: `Changed the setup call details:\n${notes}` })
    }

    const call = { ...parsed.value, at: now, by: userId, leadId }
    await changeOnboarding(db, orgId, (state) => ({ ...state, setupCall: call, setupCallSkipped: null }))

    // Our sales team hears at once: a phone pop-up and an email (after the answer, so the person does not wait)
    if (!recent) {
      after(async () => {
        await sendPush(db, { organizationId: salesOrg }, { kind: 'deal', title: 'New sign-up wants a setup call', body: `${org.name || 'A new business'} · ${parsed.value.phone}`, open: 'deals', tag: `setup:${orgId}` }).catch(() => null)
        const to = getSuperAdminEmails()
        const html = `<p><strong>${escapeHtml(org.name || 'A new business')}</strong> asked our team to call and set things up.</p><pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(notes)}</pre><p>It is a deal in the Sales Pipeline of our own workspace.</p>`
        for (const address of to) await sendEmail({ to: address, subject: `Setup call: ${org.name || 'new sign-up'}`, html, text: notes }).catch(() => null)
      })
    }

    return NextResponse.json({ success: true, setupCall: { ...call, sentence: setupCallSentence(call) }, already: Boolean(recent) })
  } catch (error: any) {
    console.error('[Welcome] Could not save:', error?.message || error)
    return NextResponse.json({ error: error?.message || 'This could not be saved. Please try again.' }, { status: 500 })
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)
}
