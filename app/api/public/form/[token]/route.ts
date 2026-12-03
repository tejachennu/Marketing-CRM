import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdminClient } from '@/lib/api-auth-helper'
import { checkRateLimit } from '@/lib/rate-limiter'
import { cleanAnswers, fileFolder, isFormLinkToken, readFields } from '@/lib/pipeline/forms-rules'
import { markOpened, requestByToken, saveAnswers } from '@/lib/pipeline/forms-store'

export const runtime = 'nodejs'

type Params = { params: Promise<{ token: string }> }

// POST { answers: { f1: '…', f2: ['…'] } }: the customer fills the form from its page (no sign-in: the link is the key)
// POST { seen: true }: the page was opened in a browser (sent by the page itself, so link previews do not count)
export async function POST(request: NextRequest, { params }: Params) {
  const { token } = await params
  if (!isFormLinkToken(token)) return NextResponse.json({ error: 'This form was not found.' }, { status: 404 })
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
  const body = await request.json().catch(() => ({}))
  const db = getSupabaseAdminClient()
  if (body?.seen === true) {
    if (!checkRateLimit(`form-seen:${ip}`, 60, 60 * 60_000).allowed) return NextResponse.json({ success: true })
    const found = await requestByToken(db, token)
    if (found) await markOpened(db, found)
    return NextResponse.json({ success: true })
  }
  if (!checkRateLimit(`form-answer:${ip}`, 20, 60 * 60_000).allowed) return NextResponse.json({ error: 'Too many tries. Please wait a little, or call the business.' }, { status: 429 })
  const found = await requestByToken(db, token)
  if (!found) return NextResponse.json({ error: 'This form was not found.' }, { status: 404 })
  // Files only from this form's own folder (uploaded through /upload)
  const parsed = cleanAnswers(readFields((found.snapshot || {}).fields), body?.answers, { fileFolder: (fieldId) => fileFolder(found.organization_id, found.id, fieldId) })
  if ('error' in parsed) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 })
  const result = await saveAnswers(db, found, parsed.value, 'web')
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 409 })
  return NextResponse.json({ success: true })
}
