import { NextResponse } from 'next/server'
import { checkEnquiry } from '@/lib/enquiry'
import { deliverEnquiry } from '@/lib/deliver'
import { SITE } from '@/lib/site'

export const runtime = 'nodejs'

// A few enquiries per address in 10 minutes is plenty for a person and stops a script.
// Kept in memory: good enough for one small site (each server copy counts on its own).
const WINDOW_MS = 10 * 60 * 1000
const MAX_PER_WINDOW = 5
const seen = new Map<string, number[]>()

function tooMany(ip: string): boolean {
  const now = Date.now()
  const recent = (seen.get(ip) ?? []).filter((t) => now - t < WINDOW_MS)
  recent.push(now)
  seen.set(ip, recent)
  if (seen.size > 5000) seen.clear()
  return recent.length > MAX_PER_WINDOW
}

const callUs = `Please call us on ${SITE.phones[0].label}.`

function problem(status: number, message: string, field?: string) {
  return NextResponse.json({ error: { message, ...(field ? { field } : {}) } }, { status })
}

export async function POST(request: Request) {
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return problem(400, 'Something went wrong with the form. Please try again.')
  }

  // A hidden box only robots fill in: say thank you and drop it.
  if (typeof body.company === 'string' && body.company.trim() !== '') {
    return NextResponse.json({ ok: true })
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (tooMany(ip)) return problem(429, `You have sent several messages already. ${callUs}`)

  const checked = checkEnquiry(body)
  if (!checked.ok) return problem(400, checked.problem.message, checked.problem.field)

  const page = request.headers.get('referer') || SITE.url
  const result = await deliverEnquiry(checked.enquiry, page)
  if (result === 'sent') return NextResponse.json({ ok: true })
  if (result === 'not_set_up') return problem(503, `Online messages are not switched on yet. ${callUs}`)
  return problem(502, `Your message could not be sent just now. ${callUs}`)
}
