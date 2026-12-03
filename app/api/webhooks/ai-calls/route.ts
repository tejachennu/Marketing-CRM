import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdminClient } from '@/lib/api-auth-helper'
import { readSarvamWebhook } from '@/lib/ai-calls/rules'
import { advanceRun, saveCallResult } from '@/lib/ai-calls/store'

export const runtime = 'nodejs'
export const maxDuration = 60

function tokenOk(given: string): boolean {
  const want = String(process.env.AI_CALL_WEBHOOK_SECRET || '')
  if (want.length < 16 || given.length !== want.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(want))
}

/**
 * POST: Sarvam Voice Agents sends one result per call attempt (connected, no answer, busy or failed) with the
 * transcript and the agent's answers. Sarvam does not sign it, so the URL carries AI_CALL_WEBHOOK_SECRET.
 * The result is saved once, then the next person in that list is called.
 */
export async function POST(request: NextRequest) {
  if (!tokenOk(new URL(request.url).searchParams.get('token') || '')) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const result = readSarvamWebhook(body)
  if (!result) return NextResponse.json({ error: 'No attempt_id' }, { status: 400 })
  const db = getSupabaseAdminClient()
  const saved = await saveCallResult(db, result)
  if (saved.runId) await advanceRun(db, saved.runId).catch(() => null)
  return NextResponse.json({ ok: true, saved: saved.saved })
}
