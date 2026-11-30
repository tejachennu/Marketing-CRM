import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, serverError } from '@/lib/pipeline/server'
import { findLead, withContacts } from '@/lib/pipeline/store'
import { cleanItems, cleanQuoteInput, itemTotals } from '@/lib/pipeline/extras-rules'
import { isUuid } from '@/lib/pipeline/rules'
import { cancelQuote, createQuote, listQuotes, loadItems, pricesIncludeGst, saveItems } from '@/lib/pipeline/extras-store'
import { appOrigin } from '@/lib/salon/server'

export const runtime = 'nodejs'

type Params = { params: Promise<{ id: string }> }

const NOT_FOUND = 'This deal was not found, or it belongs to someone else.'

const withLinks = (origin: string, quotes: any[]) => quotes.map(({ snapshot, ...quote }) => ({ ...quote, business: quote.business ?? snapshot?.business?.name ?? null, link: `${origin}/q/${quote.token}` }))

// GET ?organizationId: the deal's products and services, their totals, and its quotes (with their links)
export async function GET(request: NextRequest, { params }: Params) {
  const { id } = await params
  const access = await pipelineAccess(request, new URL(request.url).searchParams.get('organizationId'))
  if (!access.ok) return access.response
  const { db, organizationId, actor } = access.ctx
  try {
    const lead = await findLead(actor, id)
    if (!lead) return NextResponse.json({ error: NOT_FOUND }, { status: 404 })
    const [items, quotes] = await Promise.all([loadItems(db, organizationId, lead.id), listQuotes(db, organizationId, lead.id)])
    const includeGst = pricesIncludeGst(lead)
    return NextResponse.json({ success: true, items, pricesIncludeGst: includeGst, totals: itemTotals(items, includeGst), quotes: withLinks(appOrigin(request), quotes) })
  } catch (error) {
    return serverError('products', error)
  }
}

// PUT { organizationId, items: [{ name, quantity, price, discount_percent, gst_rate, product_id?, source? }], pricesIncludeGst, setValue }:
// replace the deal's lines; with setValue the deal's value becomes their total
export async function PUT(request: NextRequest, { params }: Params) {
  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'records.write')
  if (!access.ok) return access.response
  const parsed = cleanItems(body?.items)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error, field: 'items' }, { status: 400 })
  const { db, organizationId, actor, currency } = access.ctx
  try {
    const lead = await findLead(actor, id)
    if (!lead) return NextResponse.json({ error: NOT_FOUND }, { status: 404 })
    const saved = await saveItems(actor, lead, parsed.value, { pricesIncludeGst: body?.pricesIncludeGst !== false, setValue: body?.setValue !== false, currency })
    const [withContact] = await withContacts(db, organizationId, [saved.lead])
    return NextResponse.json({ success: true, items: saved.items, totals: saved.totals, pricesIncludeGst: body?.pricesIncludeGst !== false, lead: withContact })
  } catch (error) {
    return serverError('products save', error)
  }
}

// POST { organizationId, action: 'quote', validDays?, note? }: a numbered quote from the lines as they are now
// POST { organizationId, action: 'cancel_quote', quoteId }: withdraw a quote the customer has not answered
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'records.write')
  if (!access.ok) return access.response
  const { db, organizationId, actor, organization, currency } = access.ctx
  try {
    const lead = await findLead(actor, id)
    if (!lead) return NextResponse.json({ error: NOT_FOUND }, { status: 404 })
    const origin = appOrigin(request)
    if (body?.action === 'cancel_quote') {
      if (!isUuid(body.quoteId)) return NextResponse.json({ error: 'Choose a quote.' }, { status: 400 })
      const result = await cancelQuote(actor, body.quoteId)
      if ('error' in result) return NextResponse.json({ error: result.error }, { status: 409 })
      return NextResponse.json({ success: true, quote: withLinks(origin, [result.quote])[0], quotes: withLinks(origin, await listQuotes(db, organizationId, lead.id)) })
    }
    if (body?.action !== 'quote') return NextResponse.json({ error: 'Nothing to do.' }, { status: 400 })
    const input = cleanQuoteInput(body)
    if ('error' in input) return NextResponse.json({ error: input.error, field: input.field }, { status: 400 })
    const result = await createQuote(actor, lead, input.value, { organization, currency })
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json({ success: true, quote: withLinks(origin, [result.quote])[0], quotes: withLinks(origin, await listQuotes(db, organizationId, lead.id)) })
  } catch (error) {
    return serverError('quote', error)
  }
}
