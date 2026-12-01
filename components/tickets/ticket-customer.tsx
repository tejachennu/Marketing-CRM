'use client'

/**
 * "About <customer>" on a ticket (owner, 1 Dec 2026: "tickets for all 3 common"): the customer from the business app
 * in use, read by `GET /api/tickets?view=one` (lib/tickets/customer.ts): next booking and last bill (Front Desk),
 * latest order (E-commerce), open deal (Sales Pipeline add-on). Shows nothing when none of them is in use.
 */

import { useEffect, useState } from 'react'
import { CalendarDays, ChevronRight, ReceiptText, ShoppingBag, TrendingUp } from 'lucide-react'
import { customerFacts, nothingYet, type CustomerFact, type TicketCustomer } from '@/lib/tickets/customer-facts'
import { screenCurrency } from '@/lib/money'
import { api } from '../salon/ui'

const ICONS = { booking: CalendarDays, bill: ReceiptText, order: ShoppingBag, deal: TrendingUp } as const

export function TicketCustomerSection({ orgId, ticketId, firstName, labelClass }: { orgId: string; ticketId: string; firstName: string; labelClass: string }) {
  const [customer, setCustomer] = useState<TicketCustomer | null | undefined>(undefined)

  useEffect(() => {
    let live = true
    setCustomer(undefined)
    api(`/api/tickets?organizationId=${orgId}&view=one&id=${encodeURIComponent(ticketId)}`)
      .then((data) => { if (live) setCustomer(data.customer || null) })
      .catch(() => { if (live) setCustomer(null) })
    return () => { live = false }
  }, [orgId, ticketId])

  // An older server, a failed read, or no business app in use: nothing to show
  if (customer === null || (customer && !customer.connectors?.length)) return null
  const facts = customer ? customerFacts(customer, Date.now(), screenCurrency()) : []

  return (
    <section className="px-4 pt-4">
      <h3 className={`${labelClass} mb-1.5`}>About {firstName}</h3>
      {customer === undefined ? (
        <div className="space-y-2 animate-pulse" aria-label="Looking up the customer">
          {[70, 55].map((w, i) => <div key={i} className="h-11 rounded-xl bg-[#f4f6fa] dark:bg-slate-800" style={{ width: `${w}%` }} />)}
        </div>
      ) : facts.length === 0 ? (
        <p className="text-[14px] text-[#6B7894] dark:text-slate-400">{nothingYet(customer.connectors)}</p>
      ) : (
        <ul className="divide-y divide-[#eef1f6] dark:divide-slate-800 rounded-xl border border-[#eef1f6] dark:border-slate-800">
          {facts.map((fact) => <FactRow key={fact.kind} fact={fact} />)}
        </ul>
      )}
    </section>
  )
}

function FactRow({ fact }: { fact: CustomerFact }) {
  const Icon = ICONS[fact.kind]
  const body = (
    <>
      <span className={`h-9 w-9 shrink-0 rounded-xl flex items-center justify-center ${fact.alert ? 'bg-[#fdf0f0] text-[#b91c1c] dark:bg-red-950/30 dark:text-red-300' : 'bg-[#e7f5f0] text-[#008069] dark:bg-emerald-950/40 dark:text-emerald-300'}`}>
        <Icon size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-semibold text-[#6B7894] dark:text-slate-400">{fact.label}</span>
        <span className={`block text-[14.5px] font-semibold [overflow-wrap:anywhere] ${fact.alert ? 'text-[#b91c1c] dark:text-red-300' : 'text-[#0E1B3D] dark:text-white'}`}>{fact.title}</span>
        {fact.line && <span className="block text-[13px] text-[#4a5672] dark:text-slate-300 [overflow-wrap:anywhere]">{fact.line}</span>}
      </span>
      {fact.href && <ChevronRight size={16} className="shrink-0 text-[#8a94a8]" />}
    </>
  )
  const row = 'flex items-start gap-3 px-3 py-2.5'
  if (!fact.href) return <li className={row}>{body}</li>
  // The bill is the customer's own page: a new tab; the deal and orders are inside the dashboard
  const outside = fact.kind === 'bill'
  return (
    <li>
      <a href={fact.href} target={outside ? '_blank' : undefined} rel={outside ? 'noopener noreferrer' : undefined}
        className={`${row} hover:bg-[#f4f6fa] dark:hover:bg-slate-800/60 rounded-xl`}>
        {body}
      </a>
    </li>
  )
}
