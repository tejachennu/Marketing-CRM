import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { InvoiceDocument, invoiceDate, invoiceMoney, type InvoiceAmountRow, type InvoiceView } from '@/components/invoice/invoice-document'
import { QuoteAnswer } from '@/components/quotes/quote-answer'
import { getSupabaseAdminClient } from '@/lib/api-auth-helper'
import { BRAND } from '@/lib/brand'
import { amountInWords } from '@/lib/salon/invoice'
import { isQuoteToken, quoteState } from '@/lib/pipeline/extras-rules'
import { quoteByToken, type QuoteSnapshot } from '@/lib/pipeline/extras-store'

// A quote from the Sales Pipeline (/q/<token>): the customer reads it, then accepts or declines it here.

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ token: string }> }

async function load(token: string) {
  if (!isQuoteToken(token)) return null
  return quoteByToken(getSupabaseAdminClient(), token)
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params
  const quote = await load(token)
  const business = (quote?.snapshot as QuoteSnapshot | undefined)?.business?.name
  return { title: quote ? `Quote ${quote.number}${business ? ` from ${business}` : ''}` : 'Quote', robots: { index: false, follow: false } }
}

function quoteView(quote: any): InvoiceView {
  const snap = (quote.snapshot || {}) as QuoteSnapshot
  const money = (value: unknown) => invoiceMoney(value, snap.currency)
  const state = quoteState(quote)
  const totals = snap.totals || { subtotal: 0, discount: 0, taxable: 0, gst: 0, total: Number(quote.total) || 0, gstByRate: [] }
  const withGst = (totals.gst || 0) > 0
  const business = snap.business || ({} as QuoteSnapshot['business'])
  const customer = snap.customer || ({} as QuoteSnapshot['customer'])

  const rows: InvoiceAmountRow[] = [{ label: 'Subtotal', value: money(totals.subtotal) }]
  if (totals.discount > 0) rows.push({ label: 'Discount', value: money(totals.discount), minus: true })
  if (withGst) {
    rows.push({ label: 'Taxable value', value: money(totals.taxable) })
    rows.push({ label: snap.pricesIncludeGst ? 'GST (in the prices)' : 'GST', value: money(totals.gst) })
  }
  const named = customer.company && customer.name && customer.company !== customer.name
  return {
    title: 'QUOTATION',
    docName: 'Quote',
    numberLabel: 'Quote no.',
    number: String(quote.number || ''),
    date: invoiceDate(quote.created_at),
    stamp: state === 'sent' ? 'waiting' : state,
    notice: state === 'cancelled' ? 'The business has withdrawn this quote.' : state === 'expired' ? 'This quote has expired. Ask the business for a new one.' : null,
    business: {
      name: business.name || 'Quote',
      legalName: business.legalName || null,
      logo: business.logo || null,
      address: business.address || null,
      contact: [business.phone, business.email].filter(Boolean) as string[],
      gstin: business.gstin || null,
    },
    facts: snap.validUntil ? [{ label: 'Valid till', value: invoiceDate(`${snap.validUntil}T12:00:00+05:30`) }] : [],
    headline: { label: 'Total', value: money(totals.total) },
    parties: [
      { label: 'Quote for', title: customer.company || customer.name || 'You', lines: [named ? customer.name : null, customer.phone ? `+${String(customer.phone).replace(/\D/g, '')}` : null, customer.email].filter(Boolean) as string[] },
      ...(snap.title ? [{ label: 'About', title: snap.title, lines: [] }] : []),
    ],
    itemHeading: 'Item',
    showTax: withGst,
    lines: (snap.lines || []).map((line) => ({
      name: line.name,
      details: line.discount_percent > 0 ? [`${line.discount_percent}% off`] : [],
      quantity: line.quantity,
      rate: money(line.price),
      taxable: money(line.taxable),
      gst: `${line.gst_rate || 0}%`,
      amount: money(line.total),
    })),
    taxSummary: withGst ? {
      igst: false,
      rows: (totals.gstByRate || []).map((row) => ({ rate: `${row.rate}%`, taxable: money(row.taxable), cgst: money(row.gst / 2), sgst: money(row.gst / 2), igst: money(row.gst) })),
    } : null,
    totals: rows,
    total: { label: 'Total', value: money(totals.total) },
    after: [],
    amountInWords: (snap.currency || 'INR') === 'INR' ? amountInWords(totals.total) : '',
    notes: withGst ? [snap.pricesIncludeGst ? 'Prices include GST.' : 'GST is added to the prices.'] : [],
    footer: { message: snap.note || 'Thank you for your interest.', madeWith: `Made with ${BRAND.name}` },
  }
}

export default async function PublicQuotePage({ params }: Props) {
  const { token } = await params
  const quote = await load(token)
  if (!quote) notFound()
  const snap = (quote.snapshot || {}) as QuoteSnapshot
  return (
    <InvoiceDocument view={quoteView(quote)}>
      <QuoteAnswer
        token={token}
        state={quoteState(quote)}
        answeredAt={quote.answered_at || null}
        business={snap.business?.name || 'The business'}
        phone={snap.business?.phone || null}
        number={String(quote.number || '')}
        total={invoiceMoney(quote.total, snap.currency)}
      />
    </InvoiceDocument>
  )
}
