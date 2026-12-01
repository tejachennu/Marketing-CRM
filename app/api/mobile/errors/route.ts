import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser, getSupabaseAdminClient } from '@/lib/api-auth-helper'
import { cleanAppError, saveAppError } from '@/lib/app-errors'
import { checkRateLimit } from '@/lib/rate-limiter'

export const runtime = 'nodejs'

/**
 * POST { kind, message, stack, screen, appVersion, platform }: an error the phone app ran into (crash reporting in our
 * own hands; Super Admin → App problems). Works before sign-in too (a crash on the sign-in page), with a lower limit.
 * Always answers 200 when the report is well formed, so the app never retries in a loop.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const report = cleanAppError(body)
  if (!report) return NextResponse.json({ error: 'Nothing to report.' }, { status: 400 })
  const user = await getAuthenticatedUser(request).catch(() => null)
  const address = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  // 30 an hour for a signed-in person, 10 an hour per address before sign-in
  const limit = user ? checkRateLimit(`app-errors:user:${user.id}`, 30, 3600_000) : checkRateLimit(`app-errors:ip:${address}`, 10, 3600_000)
  if (!limit.allowed) return NextResponse.json({ success: true, kept: false })
  const saved = await saveAppError(getSupabaseAdminClient(), { organizationId: (user as any)?.organization_id || null, userId: user?.id || null }, report)
  return NextResponse.json({ success: true, kept: saved !== 'failed' })
}
