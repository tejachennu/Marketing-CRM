'use client'

import { Check, Loader2, MessageCircle } from 'lucide-react'
import { ADS_OFFER } from '@/lib/plans'
import { whatsappUs } from '@/lib/brand'

export interface PlanView {
  id: string
  name: string
  tagline: string
  price: number
  whatsapp: 'shared' | 'own'
  features: string[]
}

// ₹145.50, not ₹145.5: paise always in pairs
const rupees = (value: number) => `₹${value.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`
const card = 'bg-white dark:bg-[#111b21] rounded-2xl border border-[#e3e8f2] dark:border-slate-800'

/**
 * Every plan side by side, with the one the workspace is on marked. Choosing another one starts the
 * change (free on the trial; an upgrade pays the difference; a downgrade starts on the bill date).
 */
export function PlanPicker({ plans, currentId, pendingId, canChange, busyId, onChoose }: {
  plans: PlanView[]
  currentId: string
  pendingId?: string | null
  canChange: boolean
  busyId: string | null
  onChoose: (plan: PlanView) => void
}) {
  const currentPrice = plans.find((plan) => plan.id === currentId)?.price ?? 0
  return (
    <section id="plans" aria-labelledby="plans-title" className={`${card} p-4 sm:p-6`}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 id="plans-title" className="text-[20px] sm:text-[22px] font-extrabold text-[#0E1B3D] dark:text-white">Plans</h2>
          <p className="text-[14.5px] text-[#4a5672] dark:text-slate-400 mt-0.5">Monthly, plus 18% GST. Change any time.</p>
        </div>
        <p className="text-[13.5px] text-[#6B7894]">Upgrade: pay only the difference for the days left. Downgrade: starts on your next bill date.</p>
      </div>
      {/* Four across only on very wide screens: with the side menu open they were squeezed and the prices broke */}
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
        {plans.map((plan) => {
          const current = plan.id === currentId
          const pending = plan.id === pendingId
          const label = current ? 'Your plan' : pending ? 'Starts on your bill date' : plan.price > currentPrice ? `Upgrade to ${plan.name}` : `Switch to ${plan.name}`
          return (
            <div key={plan.id} className={`rounded-xl border p-4 flex flex-col min-w-0 ${current ? 'border-[#008069] bg-[#f0f9f6] dark:bg-[#0E1B3D]/40' : 'border-[#e3e8f2] dark:border-slate-800'}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[16px] font-extrabold text-[#0E1B3D] dark:text-white">{plan.name}</h3>
                {current && <span className="text-[11.5px] font-bold px-2 py-0.5 rounded-full bg-[#008069] text-white">Current</span>}
              </div>
              <p className="mt-1 whitespace-nowrap"><span className="text-[24px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white tabular-nums">{rupees(plan.price)}</span><span className="text-[13px] font-semibold text-[#6B7894]"> / month</span></p>
              <p className="text-[13px] text-[#4a5672] dark:text-slate-400 mt-1 leading-snug">{plan.tagline}</p>
              {plan.whatsapp === 'shared' && (
                <p className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#4a5672] dark:text-slate-300">
                  <MessageCircle size={14} className="shrink-0 text-[#008069]" /> No WhatsApp setup needed
                </p>
              )}
              <ul className="mt-3 space-y-2 flex-1">
                {plan.features.map((feature) => feature.endsWith(':') ? (
                  <li key={feature} className="text-[11.5px] font-bold uppercase tracking-wide text-[#8a94a8]">{feature.slice(0, -1)}</li>
                ) : (
                  <li key={feature} className="flex items-start gap-2 text-[13px] leading-snug text-[#0E1B3D] dark:text-slate-200">
                    <Check size={15} className="shrink-0 mt-0.5 text-[#008069]" /> <span className="min-w-0">{feature}</span>
                  </li>
                ))}
              </ul>
              {canChange && (
                <button type="button" disabled={current || pending || busyId !== null} onClick={() => onChoose(plan)}
                  className={`mt-4 h-11 sm:h-10 w-full rounded-lg text-[13.5px] font-bold inline-flex items-center justify-center gap-2 transition-colors ${current || pending ? 'bg-[#eef1f6] text-[#6B7894] dark:bg-slate-800 cursor-default' : 'bg-[#008069] hover:bg-[#006d5b] text-white cursor-pointer disabled:opacity-50'}`}>
                  {busyId === plan.id && <Loader2 size={15} className="animate-spin" />} {label}
                </button>
              )}
            </div>
          )
        })}
      </div>
      {/* Ads on their own are priced for each business (owner's pricing sheet): talk to us */}
      <div className="mt-3 rounded-xl border border-[#e3e8f2] dark:border-slate-800 bg-[#f4f6fa] dark:bg-slate-800/50 p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="min-w-0">
          <h3 className="text-[15.5px] font-extrabold text-[#0E1B3D] dark:text-white">{ADS_OFFER.name}: {ADS_OFFER.tagline.toLowerCase()}</h3>
          <p className="text-[13.5px] text-[#4a5672] dark:text-slate-400 mt-0.5">{ADS_OFFER.features.slice(0, 3).join(' · ')}. Priced for your business.</p>
        </div>
        <a href={whatsappUs('Hi, I want to know about the Ads plan')} target="_blank" rel="noopener noreferrer"
          className="h-10 shrink-0 px-4 rounded-lg inline-flex items-center justify-center gap-2 text-[13.5px] font-bold border border-[#d5ddeb] dark:border-slate-700 text-[#0E1B3D] dark:text-white hover:border-[#008069] hover:text-[#008069]">
          <MessageCircle size={15} /> Talk to us
        </a>
      </div>
    </section>
  )
}
