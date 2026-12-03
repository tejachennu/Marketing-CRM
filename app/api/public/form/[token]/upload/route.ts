import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdminClient } from '@/lib/api-auth-helper'
import { checkRateLimit } from '@/lib/rate-limiter'
import { isFormLinkToken } from '@/lib/pipeline/forms-rules'
import { fileUploadAddress, requestByToken } from '@/lib/pipeline/forms-store'

export const runtime = 'nodejs'

type Params = { params: Promise<{ token: string }> }

// POST { fieldId, fileName, size }: a one-time address for the customer's browser to upload one photo or file to,
// for a "Photo or file" question of this form (no sign-in: the link is the key). Returns { path, token, bucket }.
export async function POST(request: NextRequest, { params }: Params) {
  const { token } = await params
  if (!isFormLinkToken(token)) return NextResponse.json({ error: 'This form was not found.' }, { status: 404 })
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
  if (!checkRateLimit(`form-upload:${ip}`, 30, 60 * 60_000).allowed) return NextResponse.json({ error: 'Too many files. Please wait a little.' }, { status: 429 })
  const body = await request.json().catch(() => ({}))
  const db = getSupabaseAdminClient()
  const found = await requestByToken(db, token)
  if (!found) return NextResponse.json({ error: 'This form was not found.' }, { status: 404 })
  const result = await fileUploadAddress(db, found, { fieldId: body?.fieldId, fileName: body?.fileName, size: body?.size })
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json(result)
}
