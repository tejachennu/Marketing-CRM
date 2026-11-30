'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Blocks, Check, Loader2, ShoppingBag, TrendingUp } from 'lucide-react'
import { FrontDeskIcon } from '@/components/salon/front-desk-icon'
import type { LucideIcon } from 'lucide-react'
import { CONNECTORS, isAddOn, type ConnectorKey } from '@/lib/connectors'
import { can } from '@/lib/rbac'
import { api, card, primaryButton, secondaryButton, Toast, Toggle, useToast, useWorkspace } from '@/components/salon/ui'
import { useConfirm } from '@/lib/dialog-context'

const ICONS: Record<ConnectorKey, LucideIcon> = { salon: FrontDeskIcon, ecommerce: ShoppingBag, pipeline: TrendingUp }

const LOOKS: Record<ConnectorKey, { band: string; icon: string; tags: string[]; tick: string }> = {
  salon: { band: 'bg-[#e7f5f0] dark:bg-emerald-950/30', icon: 'bg-[#008069]', tags: ['Bookings', 'Billing', 'Reviews'], tick: 'bg-[#e7f5f0] text-[#008069] dark:bg-emerald-950/40 dark:text-emerald-300' },
  ecommerce: { band: 'bg-[#e7f5f0] dark:bg-[#0E1B3D]/30', icon: 'bg-[#008069]', tags: ['Catalog', 'Payments', 'Orders'], tick: 'bg-[#e7f5f0] text-[#006d5b] dark:bg-[#0E1B3D]/40 dark:text-[#8fcfbf]' },
  pipeline: { band: 'bg-[#f4f6fa] dark:bg-slate-800/40', icon: 'bg-[#0E1B3D] dark:bg-slate-700', tags: ['Deals', 'Follow-ups', 'Reports'], tick: 'bg-[#f4f6fa] text-[#0E1B3D] dark:bg-slate-800 dark:text-slate-100' },
}

export default function ConnectorsPage() {
  const { workspace, error } = useWorkspace()
  const { toast, flash } = useToast()
  const confirm = useConfirm()
  const [state, setState] = useState<Record<string, boolean> | null>(null)
  // Switched on but outside the plan (more connectors on than the plan includes)
  const [inactive, setInactive] = useState<Record<string, boolean>>({})
  const [plan, setPlan] = useState<{ connectors: number; only: string[] } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const apply = (data: any) => {
    setState(Object.fromEntries((data.connectors || []).map((c: any) => [c.key, c.enabled])))
    setInactive(Object.fromEntries((data.connectors || []).map((c: any) => [c.key, c.enabled && c.active === false])))
    setPlan(data.plan || null)
  }

  const load = useCallback(async (orgId: string) => {
    apply(await api(`/api/connectors?organizationId=${orgId}`))
  }, [])

  useEffect(() => {
    if (workspace) load(workspace.orgId).catch((err) => flash('error', err.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace, load])

  const canSwitch = can(workspace?.me, 'settings.manage')

  const nameOf = (key: string) => CONNECTORS.find((c) => c.key === key)?.name || key

  async function toggle(key: ConnectorKey, enabled: boolean) {
    if (!workspace) return
    // One business app at a time: switching another one on switches the current one off (ask first). Add-ons
    // (Sales Pipeline) switch nothing off.
    const others = isAddOn(key) ? [] : Object.keys(state || {}).filter((k) => k !== key && !isAddOn(k as ConnectorKey) && state?.[k] && !inactive[k])
    if (enabled && others.length) {
      const ok = await confirm({
        title: `Use ${nameOf(key)} instead?`,
        message: `You can use one business app at a time. ${others.map(nameOf).join(' and ')} will be switched off. Nothing is deleted: switch back any time and everything is still there.`,
        confirmLabel: `Use ${nameOf(key)}`,
      })
      if (!ok) return
    }
    if (!enabled) {
      const ok = await confirm({
        title: `Switch ${nameOf(key)} off?`,
        message: `It leaves your menu. Nothing is deleted: switch it back on any time.`,
        confirmLabel: 'Switch off',
      })
      if (!ok) return
    }
    setBusy(key)
    try {
      const data = await api('/api/connectors', { method: 'POST', body: JSON.stringify({ organizationId: workspace.orgId, key, enabled }) })
      apply(data)
      // The menu picks up the change straight away
      window.dispatchEvent(new Event('organization-features-changed'))
      const name = nameOf(key)
      const off = (data.switchedOff || []).map(nameOf)
      flash('success', enabled ? `${name} is on${off.length ? ` (${off.join(' and ')} switched off)` : ''}. Find it in the menu.` : `${name} is off.`)
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[#f6f8fc] dark:bg-[#0b141a]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="flex items-center gap-3.5">
          <span className="h-12 w-12 sm:h-14 sm:w-14 shrink-0 rounded-2xl bg-[#0E1B3D] dark:bg-white text-white dark:text-[#0E1B3D] flex items-center justify-center shadow-lg shadow-[#0E1B3D]/20"><Blocks size={24} /></span>
          <div>
            <h1 className="text-[26px] sm:text-[30px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white leading-tight">Connectors</h1>
            <p className="text-[14.5px] sm:text-[15.5px] text-[#4a5672] dark:text-slate-400">Apps made for your kind of business. Pick your business app, and add the Sales Pipeline next to it if you sell with deals and follow-ups.</p>
          </div>
        </div>

        {error && <div className={`${card} p-5 text-[15px] text-[#b91c1c]`}>{error}</div>}

        {plan && plan.only.length > 0 && (
          <div className={`${card} p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between`}>
            <p className="text-[14.5px] text-[#4a5672] dark:text-slate-300">Your plan includes {plan.only.map(nameOf).join(' or ')}. The Sales Pipeline add-on comes with Business and bigger plans.</p>
            {canSwitch && <Link href="/dashboard/billing?change=1" className={`${secondaryButton} shrink-0`}>See plans</Link>}
          </div>
        )}

        {([
          { title: 'Your business app', note: 'One at a time. Switch any time: nothing is deleted.', keys: CONNECTORS.filter((c) => !isAddOn(c.key)) },
          { title: 'Add-ons', note: 'Work next to your business app. Off until you switch them on; when off, they are hidden everywhere.', keys: CONNECTORS.filter((c) => isAddOn(c.key)) },
        ]).map((section) => (
          <section key={section.title} className="space-y-3">
            <div>
              <h2 className="text-[18px] font-extrabold text-[#0E1B3D] dark:text-white">{section.title}</h2>
              <p className="text-[14px] text-[#6B7894] dark:text-slate-400">{section.note}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {section.keys.map((connector) => {
                const Icon = ICONS[connector.key]
                const look = LOOKS[connector.key]
                const on = Boolean(state?.[connector.key])
                const outside = on && Boolean(inactive[connector.key])
                const addOn = isAddOn(connector.key)
                const anotherOn = !addOn && Object.entries(state || {}).some(([k, v]) => v && k !== connector.key && !isAddOn(k as ConnectorKey))
                return (
                  <article key={connector.key} className={`${card} overflow-hidden flex flex-col`}>
                    <div className={`h-24 ${look.band} p-5 flex items-start justify-between`}>
                      <span className={`h-14 w-14 rounded-2xl ${look.icon} text-white flex items-center justify-center shadow-sm`}><Icon size={27} /></span>
                      {state === null ? <Loader2 size={18} className="animate-spin text-[#8a94a8]" /> : (
                        <span className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[13px] font-bold ${on && !outside ? 'bg-white text-[#0E1B3D] dark:bg-slate-800 dark:text-white' : 'bg-white text-[#4a5672] dark:bg-slate-800 dark:text-slate-300'}`}>
                          {on && !outside && <Check size={14} strokeWidth={3} />} {outside ? 'Not in your plan' : on ? 'On' : 'Off'}
                        </span>
                      )}
                    </div>
                    <div className="p-5 sm:p-6 flex flex-col flex-1">
                      <h3 className="text-[21px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white">{connector.name}{addOn && <span className="ml-2 align-middle inline-flex items-center h-6 px-2 rounded-md bg-[#e7f5f0] dark:bg-emerald-950/40 text-[12px] font-bold text-[#006d5b] dark:text-emerald-300">Add-on</span>}</h3>
                      <p className="text-[15px] text-[#4a5672] dark:text-slate-400 mt-1">{connector.tagline}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {look.tags.map((tag) => <span key={tag} className="inline-flex items-center h-6 px-2 rounded-md bg-[#f4f6fa] dark:bg-slate-800 text-[12px] font-semibold text-[#4a5672] dark:text-slate-300">{tag}</span>)}
                      </div>
                      <ul className="mt-4 space-y-2.5 flex-1">
                        {connector.points.map((point) => (
                          <li key={point} className="flex items-start gap-2.5 text-[14.5px] text-[#0E1B3D] dark:text-slate-200"><span className={`h-5 w-5 shrink-0 mt-0.5 rounded-full flex items-center justify-center ${look.tick}`}><Check size={12} strokeWidth={3} /></span> {point}</li>
                        ))}
                      </ul>
                      <div className="mt-5 pt-4 border-t border-[#eef1f6] dark:border-slate-800 flex items-center justify-between gap-3">
                        {canSwitch ? (
                          <label className="flex items-center gap-3 text-[15px] font-semibold text-[#0E1B3D] dark:text-white">
                            <Toggle checked={on && !outside} disabled={state === null || busy !== null} onChange={(value) => toggle(connector.key, value)} label={`${connector.name} on or off`} />
                            {busy === connector.key ? 'Saving…' : on && !outside ? (addOn ? 'On' : 'In use') : anotherOn ? 'Use this instead' : 'Switch on'}
                          </label>
                        ) : (
                          <span className="text-[14px] text-[#6B7894]">An admin can switch this on or off.</span>
                        )}
                        {on && !outside && (
                          <Link href={connector.href} className={connector.key === 'salon' ? primaryButton : secondaryButton}>Open <ArrowRight size={17} /></Link>
                        )}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      <Toast toast={toast} />
    </div>
  )
}
