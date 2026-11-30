'use client'

/**
 * Products and quotes on a deal (owner, 30 Nov 2026): what the customer wants to buy, with counts, prices, discount and
 * GST; then a numbered quote they open from WhatsApp and accept or decline. The deal's value follows the total.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, FileText, Loader2, MessageCircle, Package, Plus, Search, Send, X } from 'lucide-react'
import { itemTotals, LINE_GST_RATES, QUOTE_STATE_LABEL, QUOTE_VALID_DAYS, quoteMessage, quoteState, readAmount, type QuoteStatus } from '@/lib/pipeline/extras-rules'
import { currencySymbol } from '@/lib/money'
import { api, input, Modal, primaryButton, secondaryButton, Toggle } from '../salon/ui'
import { money, pickedChip, plainChip, shortDate, type Deal } from './shared'

type Flash = (tone: 'success' | 'error', text: string) => void

export interface ItemRow { id?: string; name: string; quantity: number; price: number; discount_percent: number; gst_rate: number; product_id: string | null; source: 'product' | 'service' | null }
export interface Quote { id: string; number: string; status: string; total: number | string; valid_until: string | null; created_at: string; viewed_at: string | null; answered_at: string | null; answer_note: string | null; token: string; link: string; business: string | null }
interface CatalogPick { id: string; name: string; price: number; gst_rate: number; source: 'product' | 'service'; category: string | null; image: string | null }
interface EditRow { key: number; name: string; quantity: string; price: string; discount_percent: string; gst_rate: number; product_id: string | null; source: 'product' | 'service' | null }

const STATE_TONE: Record<QuoteStatus | 'expired', string> = {
  sent: 'bg-[#f4f6fa] text-[#0E1B3D] dark:bg-slate-800 dark:text-slate-100',
  accepted: 'bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300',
  declined: 'bg-[#fdf0f0] text-[#b91c1c] dark:bg-red-950/30 dark:text-red-300',
  cancelled: 'bg-[#f4f6fa] text-[#6B7894] dark:bg-slate-800 dark:text-slate-400',
  expired: 'bg-[#f4f6fa] text-[#6B7894] dark:bg-slate-800 dark:text-slate-400',
}

const num = (value: string) => { const n = readAmount(value); return Number.isFinite(n) ? n : 0 }
const plain = (value: number) => (Number.isInteger(value) ? String(value) : String(value))

/** "2 × ₹500 · 10% off · GST 18%" */
function lineFacts(item: Pick<ItemRow, 'quantity' | 'price' | 'discount_percent' | 'gst_rate'>, currency: string) {
  return [`${item.quantity} × ${money(item.price, currency)}`, item.discount_percent > 0 && `${item.discount_percent}% off`, item.gst_rate > 0 && `GST ${item.gst_rate}%`].filter(Boolean).join(' · ')
}

export function DealProducts({ orgId, deal, currency, canWrite, conversationId, flash, onDealChanged, onHistoryChanged }: {
  orgId: string
  deal: Deal
  currency: string
  canWrite: boolean
  conversationId: string | null
  flash: Flash
  onDealChanged: (deal: Deal) => void
  onHistoryChanged: () => void
}) {
  const [items, setItems] = useState<ItemRow[] | null>(null)
  const [includeGst, setIncludeGst] = useState(true)
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [editing, setEditing] = useState(false)
  const [quoting, setQuoting] = useState(false)
  const [sharing, setSharing] = useState<Quote | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await api(`/api/pipeline/leads/${deal.id}/products?organizationId=${orgId}`)
      setItems(result.items || []); setIncludeGst(result.pricesIncludeGst !== false); setQuotes(result.quotes || [])
    } catch (err: any) {
      setError(err.message); setItems([])
    }
  }, [deal.id, orgId])
  useEffect(() => { load() }, [load])

  const totals = useMemo(() => itemTotals(items || [], includeGst), [items, includeGst])

  return (
    <section className="rounded-2xl border border-[#e3e8f2] dark:border-slate-700 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-[15px] font-bold text-[#0E1B3D] dark:text-white"><Package size={16} className="text-[#008069]" /> Products and quotes</h3>
        {canWrite && items && items.length > 0 && <button type="button" onClick={() => setEditing(true)} className={`${secondaryButton} h-9 text-[14px]`}>Change</button>}
      </div>
      {error && <p className="mt-2 text-[14px] text-[#b91c1c]">{error}</p>}
      {items === null ? (
        <div className="mt-3 space-y-2" aria-hidden>{[0, 1].map((i) => <div key={i} className="h-10 rounded-xl bg-[#f4f6fa] dark:bg-slate-800 animate-pulse" />)}</div>
      ) : items.length === 0 ? (
        <div className="mt-1.5">
          <p className="text-[14px] text-[#6B7894]">Add what they want to buy, with prices, discount and GST. Then send a quote they accept from WhatsApp.</p>
          {canWrite && <button type="button" onClick={() => setEditing(true)} className={`${primaryButton} h-10 mt-3`}><Plus size={16} /> Add products</button>}
        </div>
      ) : (
        <>
          <ul className="mt-2.5 divide-y divide-[#eef1f6] dark:divide-slate-800">
            {items.map((item, i) => (
              <li key={item.id || i} className="py-2 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white [overflow-wrap:anywhere]">{item.name}</p>
                  <p className="text-[13px] text-[#6B7894]">{lineFacts(item, currency)}</p>
                </div>
                <p className="text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white tabular-nums whitespace-nowrap">{money(totals.lines[i]?.total ?? 0, currency)}</p>
              </li>
            ))}
          </ul>
          <div className="mt-1 pt-2.5 border-t border-[#e3e8f2] dark:border-slate-700 flex items-baseline justify-between gap-3">
            <p className="text-[13.5px] text-[#6B7894]">{totals.discount > 0 ? `${money(totals.discount, currency)} off · ` : ''}{totals.gst > 0 ? (includeGst ? 'GST included' : `GST ${money(totals.gst, currency)} added`) : 'No GST'}</p>
            <p className="text-[17px] font-extrabold text-[#0E1B3D] dark:text-white tabular-nums whitespace-nowrap">{money(totals.total, currency)}</p>
          </div>
          {canWrite && (
            <button type="button" onClick={() => setQuoting(true)} className={`${primaryButton} h-10 mt-3 w-full sm:w-auto`}><FileText size={16} /> Make a quote</button>
          )}
        </>
      )}

      {quotes.length > 0 && (
        <div className="mt-4">
          <h4 className="text-[12.5px] font-bold uppercase tracking-wide text-[#6B7894] mb-1.5">Quotes</h4>
          <ul className="space-y-1.5">
            {quotes.map((quote) => {
              const state = quoteState(quote)
              return (
                <li key={quote.id}>
                  <button type="button" onClick={() => setSharing(quote)} className="w-full text-left rounded-xl border border-[#e3e8f2] dark:border-slate-700 px-3 py-2.5 hover:border-[#8fcfbf] cursor-pointer flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white">{quote.number} · {money(quote.total, currency)}</span>
                      <span className="block text-[12.5px] text-[#6B7894] truncate">
                        {shortDate(quote.created_at)}{quote.viewed_at && state === 'sent' ? ' · Opened by the customer' : ''}{quote.answer_note ? ` · "${quote.answer_note}"` : ''}
                      </span>
                    </span>
                    <span className={`shrink-0 inline-flex items-center h-6 px-2 rounded-md text-[12px] font-semibold ${STATE_TONE[state]}`}>{QUOTE_STATE_LABEL[state]}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {editing && items && (
        <ItemsEditor orgId={orgId} dealId={deal.id} currency={currency} items={items} includeGst={includeGst} hasValue={deal.value != null && deal.value !== ''} flash={flash}
          onClose={() => setEditing(false)}
          onSaved={(result) => {
            setItems(result.items || []); setIncludeGst(result.pricesIncludeGst !== false); setEditing(false)
            if (result.lead) onDealChanged(result.lead)
            onHistoryChanged()
            flash('success', 'Products saved.')
          }} />
      )}
      {quoting && (
        <MakeQuote orgId={orgId} dealId={deal.id} currency={currency} total={totals.total} flash={flash} onClose={() => setQuoting(false)}
          onMade={(quote, all) => { setQuotes(all); setQuoting(false); setSharing(quote); onHistoryChanged() }} />
      )}
      {sharing && (
        <ShareQuote orgId={orgId} deal={deal} quote={sharing} currency={currency} canWrite={canWrite} conversationId={conversationId} flash={flash}
          onClose={() => setSharing(null)}
          onChanged={(all) => { setQuotes(all); setSharing(null); onHistoryChanged() }}
          onSent={onHistoryChanged} />
      )}
    </section>
  )
}

// ── Change the lines ────────────────────────────────────────────────────────

let rowKey = 0
const toEdit = (item: ItemRow): EditRow => ({ key: ++rowKey, name: item.name, quantity: plain(item.quantity), price: plain(item.price), discount_percent: item.discount_percent ? plain(item.discount_percent) : '', gst_rate: item.gst_rate, product_id: item.product_id, source: item.source })

function ItemsEditor({ orgId, dealId, currency, items, includeGst, hasValue, flash, onClose, onSaved }: {
  orgId: string; dealId: string; currency: string; items: ItemRow[]; includeGst: boolean; hasValue: boolean; flash: Flash
  onClose: () => void; onSaved: (result: any) => void
}) {
  const [rows, setRows] = useState<EditRow[]>(() => items.map(toEdit))
  const [gstIn, setGstIn] = useState(includeGst)
  const [setValue, setSetValue] = useState(true)
  const [q, setQ] = useState('')
  const [picks, setPicks] = useState<CatalogPick[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const lastName = useRef<HTMLInputElement | null>(null)
  const [focusNew, setFocusNew] = useState(false)
  const symbol = currencySymbol(currency)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      api(`/api/pipeline/catalog?organizationId=${orgId}&q=${encodeURIComponent(q.trim())}`).then((result) => setPicks(result.items || [])).catch(() => setPicks([]))
    }, q ? 250 : 0)
    return () => window.clearTimeout(timer)
  }, [q, orgId])
  useEffect(() => { if (focusNew) { lastName.current?.focus(); setFocusNew(false) } }, [focusNew])

  const parsed = rows.map((row) => ({ quantity: num(row.quantity) || 0, price: num(row.price), discount_percent: num(row.discount_percent), gst_rate: row.gst_rate }))
  const totals = itemTotals(parsed, gstIn)
  const change = (key: number, patch: Partial<EditRow>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  const add = (pick?: CatalogPick) => {
    if (pick) {
      // Picked again: one more of it
      const same = rows.find((row) => row.product_id === pick.id)
      if (same) { change(same.key, { quantity: plain((num(same.quantity) || 0) + 1) }); return }
    }
    setRows((current) => [...current, pick
      ? { key: ++rowKey, name: pick.name, quantity: '1', price: plain(pick.price), discount_percent: '', gst_rate: (LINE_GST_RATES as readonly number[]).includes(pick.gst_rate) ? pick.gst_rate : 0, product_id: pick.id, source: pick.source }
      : { key: ++rowKey, name: '', quantity: '1', price: '', discount_percent: '', gst_rate: 0, product_id: null, source: null }])
    if (!pick) setFocusNew(true)
  }

  const save = async () => {
    setSaving(true); setError('')
    try {
      const body = { organizationId: orgId, pricesIncludeGst: gstIn, setValue, items: rows.map((row) => ({ name: row.name, quantity: row.quantity, price: row.price, discount_percent: row.discount_percent, gst_rate: row.gst_rate, product_id: row.product_id, source: row.source })) }
      onSaved(await api(`/api/pipeline/leads/${dealId}/products`, { method: 'PUT', body: JSON.stringify(body) }))
    } catch (err: any) {
      setError(err.message); flash('error', err.message)
    } finally {
      setSaving(false)
    }
  }

  const small = 'w-full h-10 px-2.5 rounded-lg border border-[#d5ddeb] dark:border-slate-700 bg-white dark:bg-[#0b141a] text-base sm:text-[14.5px] text-[#0E1B3D] dark:text-white focus:outline-none focus:border-[#008069] focus:ring-2 focus:ring-[#008069]/15'
  const fieldLabel = 'block text-[12px] font-semibold text-[#6B7894] mb-1'

  return (
    <Modal title="Products and services" subtitle="What the customer wants to buy" onClose={onClose} size="lg"
      footer={<>
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        <button type="button" onClick={save} disabled={saving} className={primaryButton}>{saving && <Loader2 size={16} className="animate-spin" />}Save · {money(totals.total, currency)}</button>
      </>}>
      <div className="space-y-4 pb-1">
        {/* Pick from the shop's products and the Front Desk services */}
        <div>
          <label className="relative block">
            <span className="sr-only">Search your products and services</span>
            <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8a94a8]" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your products and services" className={`${input} pl-10`} />
          </label>
          {picks === null ? null : picks.length === 0 ? (
            <p className="mt-2 text-[13.5px] text-[#6B7894]">{q ? 'Nothing found with that name.' : 'No products or services saved yet.'} Type your own line below.</p>
          ) : (
            <ul className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin] @container">
              {picks.slice(0, 12).map((pick) => (
                <li key={`${pick.source}:${pick.id}`} className="shrink-0">
                  <button type="button" onClick={() => add(pick)} className="h-auto min-h-10 max-w-[220px] px-3 py-1.5 rounded-xl border border-[#d5ddeb] dark:border-slate-700 text-left hover:border-[#008069] cursor-pointer">
                    <span className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#0E1B3D] dark:text-white"><Plus size={14} className="shrink-0 text-[#008069]" /><span className="truncate">{pick.name}</span></span>
                    <span className="block pl-5 text-[12px] text-[#6B7894]">{money(pick.price, currency)}{pick.source === 'service' ? ' · service' : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* The lines */}
        {rows.length === 0 ? (
          <p className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 px-3.5 py-3 text-[14px] text-[#4a5672] dark:text-slate-300">Pick from the list above, or add your own line.</p>
        ) : (
          <ol className="space-y-2.5">
            {rows.map((row, index) => (
              <li key={row.key} className="rounded-xl border border-[#e3e8f2] dark:border-slate-700 p-3">
                <div className="flex items-start gap-2">
                  <label className="flex-1 min-w-0">
                    <span className="sr-only">Line {index + 1} name</span>
                    <input ref={index === rows.length - 1 ? lastName : undefined} value={row.name} maxLength={120} onChange={(e) => change(row.key, { name: e.target.value })} placeholder="What is it? e.g. Website design" className={`${small} font-semibold`} />
                  </label>
                  <button type="button" onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))} aria-label={`Remove ${row.name || 'this line'}`} className="h-10 w-10 shrink-0 rounded-lg flex items-center justify-center text-[#6B7894] hover:text-[#b91c1c] hover:bg-[#fdf0f0] dark:hover:bg-red-950/30 cursor-pointer"><X size={18} /></button>
                </div>
                <div className="mt-2 grid grid-cols-2 min-[480px]:grid-cols-4 gap-2">
                  <label><span className={fieldLabel}>Count</span><input value={row.quantity} onChange={(e) => change(row.key, { quantity: e.target.value })} inputMode="decimal" className={small} /></label>
                  <label><span className={fieldLabel}>Price ({symbol})</span><input value={row.price} onChange={(e) => change(row.key, { price: e.target.value })} inputMode="decimal" placeholder="0" className={small} /></label>
                  <label><span className={fieldLabel}>Discount %</span><input value={row.discount_percent} onChange={(e) => change(row.key, { discount_percent: e.target.value })} inputMode="decimal" placeholder="0" className={small} /></label>
                  <label><span className={fieldLabel}>GST</span>
                    <select value={row.gst_rate} onChange={(e) => change(row.key, { gst_rate: Number(e.target.value) })} className={`${small} cursor-pointer`}>
                      {LINE_GST_RATES.map((rate) => <option key={rate} value={rate}>{rate ? `${rate}%` : 'No GST'}</option>)}
                    </select>
                  </label>
                </div>
                <p className="mt-2 text-right text-[14px] font-semibold text-[#0E1B3D] dark:text-white tabular-nums">{money(totals.lines[index]?.total ?? 0, currency)}</p>
              </li>
            ))}
          </ol>
        )}
        <button type="button" onClick={() => add()} className={`${secondaryButton} h-10 w-full`}><Plus size={16} /> Add your own line</button>

        {/* GST and the deal's value */}
        <div className="rounded-xl border border-[#e3e8f2] dark:border-slate-700 divide-y divide-[#eef1f6] dark:divide-slate-800">
          <label className="flex items-center justify-between gap-3 px-3.5 py-3">
            <span className="min-w-0">
              <span className="block text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white">Prices include GST</span>
              <span className="block text-[13px] text-[#6B7894]">{gstIn ? 'GST is inside the prices above.' : 'GST is added on top of the prices.'}</span>
            </span>
            <Toggle checked={gstIn} onChange={setGstIn} label="Prices include GST" />
          </label>
          <label className="flex items-center justify-between gap-3 px-3.5 py-3">
            <span className="min-w-0">
              <span className="block text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white">Deal value = this total</span>
              <span className="block text-[13px] text-[#6B7894]">{hasValue ? 'Replaces the value written on the deal.' : 'The board and reports show this amount.'}</span>
            </span>
            <Toggle checked={setValue} onChange={setSetValue} label="Use the total as the deal value" />
          </label>
        </div>

        <dl className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 px-3.5 py-3 space-y-1 text-[14px]">
          <div className="flex justify-between gap-3"><dt className="text-[#4a5672] dark:text-slate-300">Subtotal</dt><dd className="tabular-nums">{money(totals.subtotal, currency)}</dd></div>
          {totals.discount > 0 && <div className="flex justify-between gap-3"><dt className="text-[#4a5672] dark:text-slate-300">Discount</dt><dd className="tabular-nums">− {money(totals.discount, currency)}</dd></div>}
          {totals.gst > 0 && <div className="flex justify-between gap-3"><dt className="text-[#4a5672] dark:text-slate-300">{gstIn ? 'GST (included)' : 'GST'}</dt><dd className="tabular-nums">{money(totals.gst, currency)}</dd></div>}
          <div className="flex justify-between gap-3 pt-1 border-t border-[#e3e8f2] dark:border-slate-700 text-[16px] font-bold text-[#0E1B3D] dark:text-white"><dt>Total</dt><dd className="tabular-nums">{money(totals.total, currency)}</dd></div>
        </dl>
        {error && <p role="alert" className="text-[14px] font-medium text-[#b91c1c]">{error}</p>}
      </div>
    </Modal>
  )
}

// ── Make a quote ────────────────────────────────────────────────────────────

function MakeQuote({ orgId, dealId, currency, total, flash, onClose, onMade }: {
  orgId: string; dealId: string; currency: string; total: number; flash: Flash
  onClose: () => void; onMade: (quote: Quote, all: Quote[]) => void
}) {
  const [days, setDays] = useState<number>(15)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const make = async () => {
    setBusy(true)
    try {
      const result = await api(`/api/pipeline/leads/${dealId}/products`, { method: 'POST', body: JSON.stringify({ organizationId: orgId, action: 'quote', validDays: days, note }) })
      onMade(result.quote, result.quotes || [result.quote])
      flash('success', `Quote ${result.quote.number} is ready.`)
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Make a quote" subtitle={`For ${money(total, currency)}, from the products on this deal`} onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        <button type="button" onClick={make} disabled={busy} className={primaryButton}>{busy ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}Make the quote</button>
      </>}>
      <div className="space-y-4 pb-1">
        <div role="radiogroup" aria-label="Valid for">
          <p className="text-[14px] font-semibold text-[#0E1B3D] dark:text-white mb-1.5">Valid for</p>
          <div className="flex flex-wrap gap-1.5">
            {QUOTE_VALID_DAYS.map((d) => (
              <button key={d} type="button" role="radio" aria-checked={days === d} onClick={() => setDays(d)}
                className={`h-9 px-3.5 rounded-full border text-[13.5px] font-semibold cursor-pointer ${days === d ? pickedChip : plainChip}`}>{d} days</button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="block text-[14px] font-semibold text-[#0E1B3D] dark:text-white mb-1.5">Note for the customer (optional)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} placeholder="Like: 50% advance, the rest on delivery. Delivery in 7 days." className={`${input} h-auto py-2.5 resize-y`} />
        </label>
        <p className="text-[13.5px] text-[#6B7894]">The customer gets a link to see the quote and accept or decline it. You will see their answer in this deal.</p>
      </div>
    </Modal>
  )
}

// ── Share a quote ───────────────────────────────────────────────────────────

function ShareQuote({ orgId, deal, quote, currency, canWrite, conversationId, flash, onClose, onChanged, onSent }: {
  orgId: string; deal: Deal; quote: Quote; currency: string; canWrite: boolean; conversationId: string | null; flash: Flash
  onClose: () => void; onChanged: (all: Quote[]) => void; onSent: () => void
}) {
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState(false)
  const [sendError, setSendError] = useState('')
  const state = quoteState(quote)
  const phone = String(deal.contact?.whatsapp || deal.contact?.phone || '').replace(/\D/g, '')
  const message = quoteMessage({ customer: deal.contact?.name, business: quote.business || 'us', number: quote.number, total: money(quote.total, currency), link: quote.link, validUntil: quote.valid_until })

  const note = async (content: string) => {
    try { await api(`/api/pipeline/leads/${deal.id}/activities`, { method: 'POST', body: JSON.stringify({ organizationId: orgId, type: 'whatsapp', content }) }); onSent() } catch {}
  }

  const sendInChat = async () => {
    if (!conversationId) return
    setBusy('chat'); setSendError('')
    try {
      await api('/api/messages/send', { method: 'POST', body: JSON.stringify({ organizationId: orgId, conversationId, message, phoneNumber: phone, channel: 'whatsapp' }) })
      flash('success', `Quote ${quote.number} sent on WhatsApp.`)
      await note(`Sent quote ${quote.number} in the WhatsApp chat`)
    } catch (err: any) {
      setSendError(err.message || 'It could not be sent.')
    } finally {
      setBusy('')
    }
  }

  const copy = async () => {
    try { await navigator.clipboard.writeText(quote.link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { window.prompt('Copy this link', quote.link) }
  }

  const cancel = async () => {
    setBusy('cancel')
    try {
      const result = await api(`/api/pipeline/leads/${deal.id}/products`, { method: 'POST', body: JSON.stringify({ organizationId: orgId, action: 'cancel_quote', quoteId: quote.id }) })
      flash('success', `Quote ${quote.number} withdrawn.`)
      onChanged(result.quotes || [])
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal title={`Quote ${quote.number}`} subtitle={`${money(quote.total, currency)} · ${QUOTE_STATE_LABEL[state]}`} onClose={onClose}>
      <div className="space-y-4 pb-2">
        {state === 'accepted' && <p className="rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/30 px-3.5 py-3 text-[14.5px] text-[#006d5b] dark:text-emerald-300 font-semibold">The customer accepted this quote{quote.answered_at ? ` on ${shortDate(quote.answered_at)}` : ''}.{quote.answer_note ? ` "${quote.answer_note}"` : ''}</p>}
        {state === 'declined' && <p className="rounded-xl bg-[#fdf0f0] dark:bg-red-950/30 px-3.5 py-3 text-[14.5px] text-[#b91c1c] font-semibold">The customer declined this quote.{quote.answer_note ? ` "${quote.answer_note}"` : ''}</p>}
        {state === 'sent' && quote.viewed_at && <p className="text-[14px] text-[#4a5672] dark:text-slate-300">The customer opened it on {shortDate(quote.viewed_at)}.</p>}

        <div>
          <p className="text-[14px] font-semibold text-[#0E1B3D] dark:text-white mb-1.5">Link to the quote</p>
          <div className="flex gap-2">
            <input readOnly value={quote.link} onFocus={(e) => e.currentTarget.select()} aria-label="Link to the quote" className={`${input} min-w-0 flex-1 text-[14px]`} />
            <button type="button" onClick={copy} className={`${secondaryButton} shrink-0 px-3`} aria-label="Copy the link">{copied ? <Check size={16} /> : <Copy size={16} />}<span className="max-[379px]:hidden">{copied ? 'Copied' : 'Copy'}</span></button>
          </div>
        </div>

        {canWrite && (state === 'sent' || state === 'accepted') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {conversationId && (
              <button type="button" onClick={sendInChat} disabled={!!busy} className={primaryButton}>{busy === 'chat' ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}Send in the WhatsApp chat</button>
            )}
            {phone && (
              <a href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" onClick={() => note(`Shared quote ${quote.number} from my WhatsApp`)} className={conversationId ? secondaryButton : primaryButton}>
                <MessageCircle size={16} /> Send from my WhatsApp
              </a>
            )}
          </div>
        )}
        {sendError && (
          <p role="alert" className="rounded-xl bg-[#fdf0f0] dark:bg-red-950/30 px-3.5 py-3 text-[14px] text-[#b91c1c]">
            {sendError} If the customer has not written in the last 24 hours, WhatsApp only allows a template: use Send template on the deal, or Send from my WhatsApp.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <a href={quote.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 h-9 text-[14px] font-semibold text-[#008069] hover:text-[#006d5b]"><ExternalLink size={15} /> Open the quote</a>
          {canWrite && state === 'sent' && (
            <button type="button" onClick={cancel} disabled={!!busy} className="inline-flex items-center gap-1.5 h-9 px-2 rounded-lg text-[13.5px] font-semibold text-[#b91c1c] hover:bg-[#fdf0f0] dark:hover:bg-red-950/30 cursor-pointer">{busy === 'cancel' && <Loader2 size={14} className="animate-spin" />}Withdraw this quote</button>
          )}
        </div>
      </div>
    </Modal>
  )
}
