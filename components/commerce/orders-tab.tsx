'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, Bell, Check, Copy, Loader2, MapPin, MessageCircle, Package, Phone, Plus, RefreshCw, Search, Store, Truck, X } from 'lucide-react'
import { NewOrderModal } from './new-order'
import { CourierPanel } from './courier-panel'
import { OrderInvoice } from './order-invoice'
import { OrderReturns } from './order-returns'
import { codCheckLabel } from '@/lib/commerce/shop-messages'
import { showPhone } from '@/lib/phone-display'
import type { CommerceOrder } from '@/lib/types'
import { useConfirm } from '@/lib/dialog-context'
import type { CommerceSummary } from '@/lib/commerce/commerce-stats'
import {
  OPEN_CHECKOUT_STATUSES,
  ORDER_STATUS_LABELS,
  TO_SHIP_STATUSES,
  formatAddress,
  formatMoney,
  getFulfillment,
  getNextOrderStatuses,
  hasPaymentRequest,
  needsRefund,
  type OrderStatus,
  type OrderView,
} from '@/lib/commerce/commerce-utils'
import { PaymentFlag, Pager, StatusBadge, cardClass, dangerButton, hintClass, iconButton, inputClass, labelClass, primaryButton, secondaryButton, sectionTitle, squareButton, useDebounced, type ShowToast } from './ui'

const PAGE_SIZE = 25
const REFRESH_MS = 30_000

const VIEWS: Array<{ id: OrderView; label: string; count: (summary: CommerceSummary) => number }> = [
  { id: 'all', label: 'All', count: (summary) => summary.total },
  { id: 'awaiting', label: 'Awaiting customer', count: (summary) => summary.awaiting },
  { id: 'to_ship', label: 'To ship', count: (summary) => summary.toShip },
  { id: 'shipped', label: 'Shipped', count: (summary) => summary.shipped },
  { id: 'delivered', label: 'Delivered', count: (summary) => summary.delivered },
  { id: 'canceled', label: 'Canceled', count: (summary) => summary.canceled },
]

const STEP_SENT: Record<string, string> = {
  address: 'the delivery address form',
  choice: 'the choice between paying online and Cash on Delivery',
  payment: 'a new payment request',
  cod: 'the Cash on Delivery confirmation',
  acknowledged: 'a note that your team will be in touch',
}

function customerName(order: CommerceOrder): string {
  return [order.contact?.first_name, order.contact?.last_name].filter(Boolean).join(' ') || order.shipping_address?.full_name || 'Customer'
}

function itemSummary(order: CommerceOrder): string {
  return order.items?.map((item) => `${item.quantity} × ${item.title}`).join(', ') || '—'
}

function paymentLabel(order: CommerceOrder): { text: string; tone: string } {
  if (needsRefund(order)) return { text: 'Paid, then canceled: refund due', tone: 'text-[#b91c1c] dark:text-red-300' }
  if (order.payment_status === 'paid') return { text: 'Paid', tone: 'text-[#008069] dark:text-[#00a884]' }
  if (order.payment_status === 'refunded') return { text: 'Refunded', tone: 'text-slate-700 dark:text-slate-200' }
  if (order.payment_status === 'failed') return { text: 'Last payment attempt failed', tone: 'text-[#b91c1c] dark:text-red-300' }
  if (order.payment_method === 'cod') return { text: 'To be collected on delivery', tone: 'text-slate-900 dark:text-white' }
  return { text: 'Not paid yet', tone: 'text-slate-900 dark:text-white' }
}

const METHOD_LABELS: Record<string, string> = {
  whatsapp_pay: 'Paid in WhatsApp',
  cod: 'Cash on Delivery',
  manual: 'Marked as paid by your team',
  razorpay_link: 'Payment link',
  razorpay: 'Paid online (Razorpay)',
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
}

/** Orders the team added: where they came from. WhatsApp carts have none. */
function channelLabel(order: CommerceOrder): string | null {
  const type = (order as any).checkout_type
  return type === 'in_store' ? 'In the shop' : type === 'phone' ? 'Phone call' : type === 'website' ? 'Website' : null
}
const handoverOf = (order: CommerceOrder): string => String((order.shipping_address as any)?.handover || '')

interface OrdersTabProps {
  orgId: string
  canEdit: boolean
  /** Returns and refunds (Team → the person's switch; lib/team-permissions.ts) */
  canRefund?: boolean
  /** Whether the store sends an address form, to say what a reminder will contain. */
  collectsAddress: boolean
  currency: string
  onSummary: (summary: CommerceSummary) => void
  summary: CommerceSummary | null
  showToast: ShowToast
}

export function OrdersTab({ orgId, canEdit, canRefund = canEdit, collectsAddress, currency, onSummary, summary, showToast }: OrdersTabProps) {
  const [adding, setAdding] = useState(false)
  const confirm = useConfirm()

  const [orders, setOrders] = useState<CommerceOrder[]>([])
  const [view, setView] = useState<OrderView>('all')
  const [search, setSearch] = useState('')
  const appliedSearch = useDebounced(search)
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState({ total: 0, pages: 1 })
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  const [selected, setSelected] = useState<CommerceOrder | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notifyCustomer, setNotifyCustomer] = useState(true)
  const [trackingNumber, setTrackingNumber] = useState('')
  const [carrier, setCarrier] = useState('')
  const [copied, setCopied] = useState(false)

  const requestRef = useRef(0)

  const load = useCallback(async (targetPage: number, options: { silent?: boolean } = {}) => {
    const requestId = ++requestRef.current
    if (!options.silent) setLoading(true)
    try {
      const params = new URLSearchParams({ organizationId: orgId, view, page: String(targetPage), limit: String(PAGE_SIZE) })
      if (appliedSearch.trim()) params.set('search', appliedSearch.trim())
      const res = await fetch(`/api/commerce/orders?${params.toString()}`)
      const data = await res.json().catch(() => ({}))
      // A newer request was sent while this one was on its way: its answer is out of date
      if (requestId !== requestRef.current) return
      if (!res.ok) throw new Error(data.error || 'Orders could not be loaded')

      setOrders(data.orders || [])
      setPagination({ total: data.pagination?.total || 0, pages: data.pagination?.pages || 1 })
      setPage(targetPage)
      if (data.summary) onSummary(data.summary)
      setError('')
      // Keep the open order in step with what the customer has done since
      setSelected((current) => (current ? (data.orders || []).find((order: CommerceOrder) => order.id === current.id) || current : current))

      // The last order of the last page moved to another view: step back
      if ((data.orders || []).length === 0 && (data.pagination?.total || 0) > 0 && targetPage > 1) {
        load(Math.min(targetPage - 1, data.pagination.pages), options)
      }
    } catch (err: any) {
      if (requestId !== requestRef.current) return
      // A failed background refresh keeps what is on screen
      if (!options.silent) setError(err.message || 'Orders could not be loaded')
    } finally {
      if (requestId === requestRef.current) setLoading(false)
    }
  }, [orgId, view, appliedSearch, onSummary])

  // A new view or search starts from the first page
  useEffect(() => {
    load(1)
  }, [load])

  // New carts and payments arrive from WhatsApp at any time: refresh quietly while the page is visible
  const pageRef = useRef(page)
  pageRef.current = page
  const busyRef = useRef(busy)
  busyRef.current = busy
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && !busyRef.current) load(pageRef.current, { silent: true })
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  const refresh = async () => {
    setRefreshing(true)
    await load(page, { silent: true })
    setRefreshing(false)
  }

  const openOrder = (order: CommerceOrder) => {
    const fulfillment = getFulfillment(order)
    setSelected(order)
    setNotifyCustomer(true)
    setTrackingNumber(fulfillment.trackingNumber)
    setCarrier(fulfillment.carrier)
    setCopied(false)
  }
  const closeOrder = useCallback(() => setSelected(null), [])

  useEffect(() => {
    if (!selected) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeOrder()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selected, closeOrder])

  /** Send a change to the server and bring the list and the open order up to date. */
  async function patchOrder(order: CommerceOrder, changes: Record<string, unknown>, action: string) {
    setBusy(action)
    try {
      const res = await fetch('/api/commerce/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id, organizationId: orgId, ...changes }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'The order could not be updated')
      setSelected((current) => (current && current.id === order.id ? { ...current, ...data.order } : current))
      await load(page, { silent: true })
      return data
    } catch (err: any) {
      showToast('error', err.message)
      // Someone else may have changed it: show its real state
      load(page, { silent: true })
      return null
    } finally {
      setBusy(null)
    }
  }

  async function changeStatus(order: CommerceOrder, status: OrderStatus) {
    const total = formatMoney(order.total_amount, currency)
    if (status === 'canceled') {
      const confirmed = await confirm({
        title: `Cancel order #${order.order_number}?`,
        message: order.payment_status === 'paid'
          ? `This order is already paid. Canceling it here does not return the money: refund ${total} through your payment provider afterwards.`
          : hasPaymentRequest(order)
            ? 'The payment request in the customer\'s chat is withdrawn too, so they can no longer pay for it. A canceled order cannot be reopened.'
            : 'A canceled order cannot be reopened.',
        confirmLabel: 'Cancel order',
        cancelLabel: 'Keep order',
        destructive: true,
      })
      if (!confirmed) return
    }
    if (status === 'paid') {
      const confirmed = await confirm({
        title: `Mark #${order.order_number} as paid?`,
        message: `Only do this if you have received ${total} outside WhatsApp (bank transfer, cash, a payment link). Payments made in the chat are recorded automatically.`,
        confirmLabel: 'Yes, it is paid',
      })
      if (!confirmed) return
    }

    const data = await patchOrder(order, {
      status,
      notifyCustomer,
      ...(status === 'shipped' ? { trackingNumber, carrier } : {}),
    }, status)
    if (!data) return

    const label = ORDER_STATUS_LABELS[status]
    const withdrawn = (status === 'canceled' && data.paymentRequestCanceled ? ' The payment request in their chat was withdrawn.' : '')
      + (status === 'canceled' && data.courierNote ? ` ${data.courierNote}` : '')
    if (!notifyCustomer) showToast('success', `Order #${order.order_number} is now “${label}”.${withdrawn}`)
    else if (data.notified) showToast('success', `Order #${order.order_number} is now “${label}”. The customer was told on WhatsApp.${withdrawn}`)
    else showToast('error', `Order #${order.order_number} is now “${label}”, but the customer was not told: ${data.notifyError || 'WhatsApp did not accept the message.'}`)
  }

  async function saveTracking(order: CommerceOrder) {
    const data = await patchOrder(order, { trackingNumber, carrier }, 'tracking')
    if (data) showToast('success', 'Tracking details saved.')
  }

  async function markRefunded(order: CommerceOrder) {
    const confirmed = await confirm({
      title: 'Mark as refunded?',
      message: `Confirm that ${formatMoney(order.total_amount, currency)} has gone back to the customer through your payment provider. This only records it here; it does not move any money.`,
      confirmLabel: 'Yes, it is refunded',
    })
    if (!confirmed) return
    const data = await patchOrder(order, { paymentStatus: 'refunded' }, 'refund')
    if (data) showToast('success', `Order #${order.order_number} is marked as refunded.`)
  }

  async function sendReminder(order: CommerceOrder) {
    setBusy('remind')
    try {
      const res = await fetch('/api/commerce/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id, organizationId: orgId, action: 'remind' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'The reminder could not be sent')
      if (data.order) setSelected((current) => (current && current.id === order.id ? { ...current, ...data.order } : current))
      showToast('success', `Reminder sent: the customer got ${STEP_SENT[data.step] || 'the next step'}.`)
    } catch (err: any) {
      showToast('error', err.message)
    } finally {
      setBusy(null)
    }
  }

  async function copyAddress(order: CommerceOrder) {
    const address = order.shipping_address
    const text = [address?.full_name, formatAddress(address), address?.phone_number].filter(Boolean).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      showToast('error', 'The address could not be copied.')
    }
  }

  const filtered = view !== 'all' || Boolean(appliedSearch.trim())
  const nextStatuses = selected ? getNextOrderStatuses(selected.status) : []
  const isOpen = selected ? OPEN_CHECKOUT_STATUSES.includes(selected.status) : false
  const isToShip = selected ? TO_SHIP_STATUSES.includes(selected.status) : false
  const fulfillment = selected ? getFulfillment(selected) : null
  const trackingChanged = Boolean(fulfillment) && (trackingNumber.trim() !== fulfillment!.trackingNumber || carrier.trim() !== fulfillment!.carrier)
  const waitingOn = selected && collectsAddress && !selected.shipping_address?.address_line_1 ? 'their delivery address' : 'payment'

  return (
    <div className="@container space-y-3">
      {/* Filters on their own row (beside the search they were cut off); search, New order and refresh below */}
      <div className={`${cardClass} p-3 flex flex-col gap-2.5`}>
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar" role="group" aria-label="Filter orders">
          {VIEWS.map((item) => {
            const active = view === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setView(item.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 h-8 max-sm:h-10 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active ? 'bg-[#008069]/10 text-[#006d5b] dark:text-[#8fcfbf] ring-1 ring-[#008069]/30' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
                {summary && <span className="tabular-nums text-slate-400">{item.count(summary).toLocaleString('en-IN')}</span>}
              </button>
            )
          })}
        </div>
        {/* Phones: the search on a row of its own (beside the buttons it shrank to a few letters) */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="relative min-w-0 basis-full @md:basis-auto @md:flex-1 @xl:max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
            <input type="text" inputMode="search" aria-label="Search orders" placeholder="Order number, name or phone" value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} pl-9 pr-8`} />
            {search && (
              <button type="button" aria-label="Clear search" onClick={() => setSearch('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <X size={13} />
              </button>
            )}
          </div>
          {canEdit && (
            <button type="button" onClick={() => setAdding(true)} title="An order taken in the shop or on a phone call" className={`${primaryButton} shrink-0 @max-md:flex-1 @xl:ml-auto`}>
              <Plus size={14} /> New order
            </button>
          )}
          <button type="button" onClick={refresh} disabled={refreshing} title="Check for new orders" aria-label="Refresh orders" className={squareButton}>
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className={`${cardClass} py-16 flex items-center justify-center gap-2 text-sm text-slate-500`}>
          <Loader2 size={18} className="animate-spin text-[#008069]" /> Loading orders…
        </div>
      ) : error ? (
        <div role="alert" className={`${cardClass} py-12 px-6 text-center`}>
          <AlertCircle size={26} className="mx-auto text-[#b91c1c]" />
          <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Orders could not be loaded</p>
          <p className="mt-1 text-xs text-slate-500 break-words">{error}</p>
          <button type="button" onClick={() => load(page)} className={`${primaryButton} mt-3`}>
            <RefreshCw size={13} /> Try again
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className={`${cardClass} py-14 px-6 text-center`}>
          <Package size={32} className="mx-auto text-slate-300 dark:text-slate-600" />
          <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">{filtered ? 'No orders match this view' : 'No orders yet'}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {filtered ? 'Try a different filter or search term.' : 'When a customer sends a cart from your WhatsApp catalog, the order appears here automatically.'}
          </p>
          {filtered && (
            <button type="button" onClick={() => { setView('all'); setSearch('') }} className="mt-3 text-xs font-bold text-[#006d5b] dark:text-[#00a884] hover:underline cursor-pointer">
              Show all orders
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Table when the content area is wide enough (at 768-1100 px with the side menu, Total was cut off) */}
          <div className={`${cardClass} hidden @4xl:block overflow-hidden`}>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Order</th>
                  <th className="py-2.5 px-4 font-semibold">Customer</th>
                  <th className="py-2.5 px-4 font-semibold">Items</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Total</th>
                  <th className="py-2.5 px-4 font-semibold">Deliver to</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    tabIndex={0}
                    onClick={() => openOrder(order)}
                    onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), openOrder(order))}
                    className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 focus-visible:bg-slate-50 dark:focus-visible:bg-slate-800/40 outline-none transition-colors"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-bold text-slate-900 dark:text-white">#{order.order_number}</div>
                      <div className="text-[11px] text-slate-400">{new Date(order.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-white truncate max-w-[160px]">{customerName(order)}</div>
                      <div className="text-[11px] text-slate-500 whitespace-nowrap">{order.contact?.phone_number ? showPhone(order.contact.phone_number) : ''}</div>
                    </td>
                    <td className="py-3 px-4 max-w-[220px]">
                      <div className="truncate text-slate-700 dark:text-slate-300">{itemSummary(order)}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusBadge status={order.status} />
                        <PaymentFlag order={order} />
                        {channelLabel(order) && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{channelLabel(order)}</span>}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">{formatMoney(order.total_amount, currency)}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-[180px]">
                      {order.shipping_address?.address_line_1 ? (
                        <span className="flex items-center gap-1">
                          <MapPin size={12} className="text-[#008069] shrink-0" />
                          <span className="truncate">{[order.shipping_address.city, order.shipping_address.pincode].filter(Boolean).join(', ') || order.shipping_address.address_line_1}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">{handoverOf(order) === 'now' ? 'Taken in the shop' : handoverOf(order) === 'pickup' ? 'Picks up' : 'No address yet'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards on phones and narrower screens, two side by side when there is room */}
          <div className="@4xl:hidden grid grid-cols-1 @xl:grid-cols-2 gap-2">
            {orders.map((order) => (
              <button key={order.id} type="button" onClick={() => openOrder(order)} className={`${cardClass} w-full text-left p-3.5 cursor-pointer`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 dark:text-white">#{order.order_number}</div>
                    <div className="text-xs text-slate-500 truncate">{customerName(order)}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusBadge status={order.status} />
                    <PaymentFlag order={order} />
                    {channelLabel(order) && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{channelLabel(order)}</span>}
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="text-slate-500 truncate pr-3">{itemSummary(order)}</span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">{formatMoney(order.total_amount, currency)}</span>
                </div>
              </button>
            ))}
          </div>

          <Pager page={page} pages={pagination.pages} total={pagination.total} pageSize={PAGE_SIZE} shown={orders.length} noun={filtered ? 'matching orders' : 'orders'} onPage={(target) => load(target)} />
        </>
      )}

      {adding && (
        <NewOrderModal
          orgId={orgId}
          currency={currency}
          onClose={() => setAdding(false)}
          showToast={showToast}
          onCreated={(order) => {
            setAdding(false)
            load(1)
            if (order) openOrder(order)
          }}
        />
      )}

      {/* ── Order details ── */}
      {selected && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`Order ${selected.order_number}`}>
          <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]" onClick={closeOrder} />
          <div className="absolute inset-y-0 right-0 w-full max-w-md bg-white dark:bg-[#111b21] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="font-bold text-base text-slate-900 dark:text-white mr-1">Order #{selected.order_number}</h3>
                  <StatusBadge status={selected.status} />
                  <PaymentFlag order={selected} />
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {new Date(selected.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                  {channelLabel(selected) && <> · <Store size={11} className="inline -mt-0.5" /> {channelLabel(selected)}</>}
                </p>
              </div>
              <button type="button" aria-label="Close order" onClick={closeOrder} className={iconButton}>
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {needsRefund(selected) && (
                <div role="alert" className="p-3 rounded-xl bg-[#fdf0f0] dark:bg-red-950/30 border border-[#f5c9c9] dark:border-red-900/60 text-xs text-[#b91c1c] dark:text-red-200 space-y-2">
                  <p className="flex items-start gap-2">
                    <AlertCircle size={15} className="shrink-0 mt-px" />
                    <span>
                      <strong className="font-semibold">Refund {formatMoney(selected.total_amount, currency)}.</strong> The customer paid for this order and it was canceled. Return the money through your payment provider.
                    </span>
                  </p>
                  {canRefund && (
                    <button type="button" onClick={() => markRefunded(selected)} disabled={busy !== null} className={`${secondaryButton} h-8`}>
                      {busy === 'refund' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} I have refunded it
                    </button>
                  )}
                </div>
              )}

              {/* Customer */}
              <section>
                <h4 className={sectionTitle}>Customer</h4>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{customerName(selected)}</p>
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                      <Phone size={11} /> {selected.contact?.phone_number ? showPhone(selected.contact.phone_number) : 'No phone number'}
                    </p>
                  </div>
                  {selected.conversation_id && (
                    <Link href={`/dashboard?conversationId=${selected.conversation_id}`} className={`${secondaryButton} h-8 px-3`}>
                      <MessageCircle size={13} /> Open chat
                    </Link>
                  )}
                </div>
                {selected.customer_note && <p className="mt-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-600 dark:text-slate-300">Note with the cart: “{selected.customer_note}”</p>}
              </section>

              {/* Items and totals */}
              <section>
                <h4 className={sectionTitle}>Items</h4>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {(selected.items || []).map((item) => (
                    <li key={item.id} className="py-2 flex items-center gap-3">
                      {item.image_url ? (
                        // Catalog images live on arbitrary CDNs, so a plain img is used rather than next/image
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.image_url} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover bg-slate-100 dark:bg-slate-800" />
                      ) : (
                        <div className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400"><Package size={16} /></div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900 dark:text-white truncate">{item.title}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {item.quantity} × {formatMoney(item.unit_price, currency)} · SKU {item.retailer_id}
                        </p>
                      </div>
                      <span className="font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">{formatMoney(item.total_price, currency)}</span>
                    </li>
                  ))}
                  {(selected.items || []).length === 0 && <li className="py-2 text-xs text-slate-500">No item details were recorded for this order.</li>}
                </ul>
                <dl className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400"><dt>Subtotal</dt><dd className="tabular-nums">{formatMoney(selected.subtotal, currency)}</dd></div>
                  {Number((selected as any).discount_amount) > 0 && (
                    <div className="flex justify-between text-slate-600 dark:text-slate-400"><dt>Offer{(selected as any).discount_code ? ` (${(selected as any).discount_code})` : ''}</dt><dd className="tabular-nums">− {formatMoney((selected as any).discount_amount, currency)}</dd></div>
                  )}
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <dt>Shipping{selected.shipping_address?.delivery_speed === 'express' ? ' (express)' : ''}</dt>
                    <dd className="tabular-nums">{Number(selected.shipping_fee) ? formatMoney(selected.shipping_fee, currency) : 'Free'}</dd>
                  </div>
                  {Number(selected.tax_amount) > 0 && (
                    <div className="flex justify-between text-slate-600 dark:text-slate-400"><dt>Tax</dt><dd className="tabular-nums">{formatMoney(selected.tax_amount, currency)}</dd></div>
                  )}
                  <div className="flex justify-between pt-1 text-sm font-bold text-slate-900 dark:text-white"><dt>Total</dt><dd className="tabular-nums">{formatMoney(selected.total_amount, currency)}</dd></div>
                </dl>
              </section>

              {/* Payment */}
              <section>
                <h4 className={sectionTitle}>Payment</h4>
                <p className="text-sm">
                  <span className={`font-semibold ${paymentLabel(selected).tone}`}>{paymentLabel(selected).text}</span>
                  {selected.payment_method && selected.payment_status === 'paid' && <span className="text-slate-500"> · {METHOD_LABELS[selected.payment_method] || selected.payment_method}</span>}
                </p>
                {codCheckLabel(selected) && (
                  <p className={`mt-1 text-xs font-semibold ${codCheckLabel(selected)!.red ? 'text-[#b91c1c]' : 'text-slate-600 dark:text-slate-300'}`}>{codCheckLabel(selected)!.text}</p>
                )}
                {hasPaymentRequest(selected) && selected.payment_status !== 'paid' && isOpen && (
                  <p className={hintClass}>A payment request is waiting in the customer&apos;s chat (reference {selected.meta_payment_reference}).</p>
                )}
              </section>

              <OrderReturns key={`returns:${selected.id}:${selected.status}:${selected.payment_status}`} orgId={orgId} orderId={selected.id} currency={currency} canEdit={canRefund} onChanged={() => { void refresh() }} showToast={showToast} />
              <OrderInvoice key={`${selected.id}:${selected.status}`} orgId={orgId} orderId={selected.id} canEdit={canEdit} showToast={showToast} />

              {/* Delivery */}
              <section>
                <div className="flex items-center justify-between">
                  <h4 className={sectionTitle}>Deliver to</h4>
                  {selected.shipping_address?.address_line_1 && (
                    <button type="button" onClick={() => copyAddress(selected)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#006d5b] dark:text-[#00a884] hover:underline cursor-pointer mb-1.5">
                      {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? 'Copied' : 'Copy address'}
                    </button>
                  )}
                </div>
                {selected.shipping_address?.address_line_1 ? (
                  <address className="not-italic p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    <p className="font-semibold text-slate-900 dark:text-white">{selected.shipping_address.full_name}</p>
                    <p>{selected.shipping_address.address_line_1}</p>
                    {selected.shipping_address.address_line_2 && <p>{selected.shipping_address.address_line_2}</p>}
                    <p>{[selected.shipping_address.city, selected.shipping_address.state, selected.shipping_address.pincode].filter(Boolean).join(', ')}</p>
                    {selected.shipping_address.phone_number && <p>{showPhone(selected.shipping_address.phone_number)}</p>}
                    <p className="mt-1 text-slate-500 capitalize">{selected.shipping_address.delivery_speed || 'standard'} delivery</p>
                    {selected.shipping_address.notes && <p className="mt-1 text-slate-500">Note: {selected.shipping_address.notes}</p>}
                  </address>
                ) : (
                  <p className="text-xs text-slate-500">
                    {handoverOf(selected) === 'now'
                      ? 'Taken in the shop.'
                      : handoverOf(selected) === 'pickup'
                        ? 'The customer picks it up from the shop.'
                        : collectsAddress ? 'The customer has not filled in the address form yet.' : 'This store does not collect addresses in the chat. Ask the customer for it in the chat.'}
                  </p>
                )}
                {fulfillment && (fulfillment.trackingNumber || fulfillment.carrier) && (
                  <p className="mt-2 text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Truck size={13} className="text-[#008069] shrink-0" />
                    <span>
                      {fulfillment.carrier || 'Shipped'}
                      {fulfillment.trackingNumber && <> · <span className="font-mono">{fulfillment.trackingNumber}</span></>}
                      {fulfillment.shippedAt && <span className="text-slate-500"> · {new Date(fulfillment.shippedAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>}
                    </span>
                  </p>
                )}
              </section>
              <CourierPanel key={selected.id} orgId={orgId} orderId={selected.id} canEdit={canEdit} onChanged={() => { void refresh() }} showToast={showToast} />
            </div>

            {/* Actions: only the moves that make sense from the current status */}
            <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1317] space-y-3">
              {nextStatuses.length === 0 ? (
                <p className="text-xs text-center text-slate-500">This order is {ORDER_STATUS_LABELS[selected.status].toLowerCase()}. No further steps.</p>
              ) : !canEdit ? (
                <p className="text-xs text-center text-slate-500">Your account is read-only, so you can view this order but not update it.</p>
              ) : (
                <>
                  {isOpen && (
                    <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                      <p className="text-xs text-slate-600 dark:text-slate-300">Waiting on the customer for <strong className="font-semibold text-slate-900 dark:text-white">{waitingOn}</strong>.</p>
                      <button type="button" onClick={() => sendReminder(selected)} disabled={busy !== null} className={`${secondaryButton} h-8 shrink-0`}>
                        {busy === 'remind' ? <Loader2 size={13} className="animate-spin" /> : <Bell size={13} />} Send reminder
                      </button>
                    </div>
                  )}

                  {(isToShip || selected.status === 'shipped') && handoverOf(selected) !== 'pickup' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="carrier" className={labelClass}>Courier</label>
                        <input id="carrier" type="text" maxLength={60} value={carrier} onChange={(event) => setCarrier(event.target.value)} placeholder="Optional" className={inputClass} />
                      </div>
                      <div>
                        <label htmlFor="tracking" className={labelClass}>Tracking number</label>
                        <input id="tracking" type="text" maxLength={80} value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} placeholder="Optional" className={inputClass} />
                      </div>
                      {selected.status === 'shipped' && trackingChanged && (
                        <button type="button" onClick={() => saveTracking(selected)} disabled={busy !== null} className={`${secondaryButton} col-span-2 h-8`}>
                          {busy === 'tracking' && <Loader2 size={13} className="animate-spin" />} Save tracking details
                        </button>
                      )}
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={notifyCustomer} onChange={(event) => setNotifyCustomer(event.target.checked)} className="h-4 w-4 rounded accent-[#008069]" />
                    Tell the customer on WhatsApp when the status changes
                  </label>

                  <div className="flex flex-wrap gap-2">
                    {nextStatuses.filter((status) => status !== 'canceled' && !(status === 'shipped' && handoverOf(selected) === 'pickup')).map((status) => (
                      <button key={status} type="button" disabled={busy !== null} onClick={() => changeStatus(selected, status)} className={`${status === 'cod_confirmed' ? secondaryButton : primaryButton} flex-1`}>
                        {busy === status && <Loader2 size={13} className="animate-spin" />}
                        {status === 'paid' ? 'Mark as paid' : status === 'cod_confirmed' ? 'Confirm as COD' : status === 'shipped' ? 'Mark as shipped' : handoverOf(selected) === 'pickup' ? 'Picked up' : 'Mark as delivered'}
                      </button>
                    ))}
                    {nextStatuses.includes('canceled') && (
                      <button type="button" disabled={busy !== null} onClick={() => changeStatus(selected, 'canceled')} className={dangerButton}>
                        {busy === 'canceled' && <Loader2 size={13} className="animate-spin" />} Cancel order
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
