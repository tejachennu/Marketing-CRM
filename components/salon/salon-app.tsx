'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, FileText, IdCard, Loader2, ReceiptText, Settings2, Sparkles, Star, Users } from 'lucide-react'
import { FrontDeskIcon } from './front-desk-icon'
import { can } from '@/lib/rbac'
import { isSafeLogoUrl } from '@/lib/salon/logo'
import { resolveRange, type DateRange } from '@/lib/salon/ranges'
import { announceFrontDeskHiddenTabs, announceFrontDeskTab, FRONT_DESK_TABS, onFrontDeskTabRequest, TAB_ACCESS, tabFromSearch, type FrontDeskTab } from '@/lib/front-desk-nav'
import { hasAccess } from '@/lib/team-permissions'
import { APPOINTMENT_PURPOSES, APPOINTMENT_TABS, frontDeskTabsFor, takesAppointments } from '@/lib/salon/appointments-switch'
import { api, card, secondaryButton, Toast, useToast, useWorkspace } from './ui'
import { SalonSetupTab, type Section } from './salon-setup'
import { SalonCounter } from './salon-counter'
import { SalonInvoices } from './salon-invoices'
import { SalonReviews } from './salon-reviews'
import { SalonTeam } from './salon-team'
import { SalonMembers } from './salon-members'
import { SalonAppointments } from './salon-appointments'
import { WalkInCounter } from './walk-in-counter'
import type { SalonSetup } from './types'

type Tab = FrontDeskTab

/**
 * Front Desk: the counter, invoices, reviews, team and setup, for any business that takes appointments, or (with
 * appointments switched off in Setup) only bills walk-ins: then the counter is the day's bills and there is no
 * Appointments tab (nor Calendar in the phone bottom bar).
 */
export function SalonApp() {
  const { workspace, error: workspaceError } = useWorkspace()
  const { toast, flash } = useToast()
  const [setup, setSetup] = useState<SalonSetup | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('counter')
  const scroller = useRef<HTMLDivElement>(null)
  const [setupSection, setSetupSection] = useState<Section>('services')
  // One date range for Invoices, Reviews and Team, so switching tabs keeps the dates
  const [range, setRange] = useState<DateRange>(() => resolveRange('month'))

  const loadSetup = useCallback(async (orgId: string) => {
    const data = await api(`/api/salon/setup?organizationId=${orgId}`)
    setSetup({ settings: data.settings, services: data.services, staff: data.staff })
    return data
  }, [])

  // What this person may do here (Team → their switches; admins and managers everything): lib/team-permissions.ts
  const me = workspace?.me as any
  const canManage = hasAccess(me, 'desk_setup')
  const canTeam = hasAccess(me, 'desk_team')
  const canVoid = hasAccess(me, 'desk_cancel_bill')
  const canDiscount = hasAccess(me, 'desk_discount')
  const tabOk = (person: any, value: Tab) => { const need = TAB_ACCESS[value]; return !need || hasAccess(person, need) }
  // Appointments switched off (Setup → Appointments): no Appointments tab; read from the setup once it is here
  const takes = setup ? takesAppointments(setup.settings) : true
  const allowed = useCallback((value: Tab) => tabOk(me, value) && (takes || !(APPOINTMENT_TABS as readonly string[]).includes(value)), [me, takes])

  useEffect(() => {
    if (!workspace) return
    loadSetup(workspace.orgId)
      .then((data) => {
        // The tab in the address (?tab=…), else Setup while there is nothing to sell yet
        const asked = tabFromSearch(window.location.search)
        const usable = asked && (takesAppointments(data.settings) || !(APPOINTMENT_TABS as readonly string[]).includes(asked))
        if (asked && usable && tabOk(workspace.me, asked)) setTab(asked)
        else if (!data.services?.length && hasAccess(workspace.me as any, 'desk_setup')) setTab('setup')
      })
      .catch((err) => setError(err.message))
  }, [workspace, loadSetup])

  /** Show a tab: kept in the address, so the phone's Back button returns to the tab before. */
  const shown = useRef<Tab>('counter')
  useEffect(() => { shown.current = tab }, [tab])
  const go = useCallback((next: Tab) => {
    if (!allowed(next)) return
    if (shown.current !== next) {
      const url = new URL(window.location.href)
      url.searchParams.set('tab', next)
      window.history.pushState(window.history.state, '', url)
      scroller.current?.scrollTo({ top: 0 })
    }
    shown.current = next
    setTab(next)
  }, [allowed])

  // The bottom bar (phones) opens tabs; Back and Forward move between them
  useEffect(() => {
    const stop = onFrontDeskTabRequest(go)
    const back = () => { const asked = tabFromSearch(window.location.search) || 'counter'; if (allowed(asked)) setTab(asked) }
    window.addEventListener('popstate', back)
    return () => { stop(); window.removeEventListener('popstate', back) }
  }, [go, allowed])

  // Setup opens on Services unless asked for a section (the templates reminder opens Templates)
  useEffect(() => { if (tab !== 'setup') setSetupSection('services') }, [tab])

  // Tell the bottom bar which tab is showing
  useEffect(() => { announceFrontDeskTab(tab) }, [tab])
  // ...and which tabs it should leave out (no Calendar while appointments are off); back to the counter if needed
  useEffect(() => {
    if (!setup) return
    announceFrontDeskHiddenTabs(FRONT_DESK_TABS.filter((id) => !frontDeskTabsFor(FRONT_DESK_TABS, takes).includes(id)))
    if (!takes && (APPOINTMENT_TABS as readonly string[]).includes(shown.current)) { shown.current = 'counter'; setTab('counter') }
  }, [setup, takes])
  const tabs: { id: Tab; label: string; icon: typeof FrontDeskIcon }[] = [
    { id: 'counter', label: 'Front Desk', icon: FrontDeskIcon },
    ...(takes ? [{ id: 'appointments' as const, label: 'Appointments', icon: CalendarDays }] : []),
    { id: 'invoices', label: 'Invoices', icon: ReceiptText },
    { id: 'members', label: 'Members', icon: IdCard },
    ...(canTeam ? [{ id: 'reviews' as const, label: 'Reviews', icon: Star }, { id: 'team' as const, label: 'Team', icon: Users }] : []),
    ...(canManage ? [{ id: 'setup' as const, label: 'Setup', icon: Settings2 }] : []),
  ]

  if (workspaceError || error) {
    return <div className="p-6"><div className={`${card} p-6 text-[15px] text-[#b91c1c]`}>{workspaceError || error}</div></div>
  }
  if (!workspace || !setup) {
    return <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin text-[#008069]" size={30} /></div>
  }

  // Without appointments, only the bill and feedback messages need a template
  const templatesNeeded = takes ? 4 : 4 - APPOINTMENT_PURPOSES.length
  const templatesSetUp = Object.entries(setup.settings.message_templates || {}).filter(([purpose, choice]) => choice && (takes || !(APPOINTMENT_PURPOSES as readonly string[]).includes(purpose))).length
  const todayLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })

  return (
    <div ref={scroller} className="@container flex-1 overflow-y-auto bg-[#f6f8fc] dark:bg-[#0b141a]">
      <div className="max-w-6xl mx-auto px-3 min-[400px]:px-4 @xl:px-6 py-4 @xl:py-7 space-y-4 @xl:space-y-5">
        <header className="flex flex-col @6xl:flex-row @6xl:items-center justify-between gap-3 @xl:gap-4">
          <div className="flex items-center gap-3 @xl:gap-3.5 min-w-0 w-full @6xl:w-auto">
            {isSafeLogoUrl(setup.settings.logo_url)
              // eslint-disable-next-line @next/next/no-img-element
              ? <span className="h-12 w-12 @xl:h-14 @xl:w-14 shrink-0 rounded-2xl bg-white border border-[#e3e8f2] dark:border-slate-700 flex items-center justify-center overflow-hidden shadow-sm"><img src={setup.settings.logo_url} alt="" className="max-h-full max-w-full object-contain p-1.5" /></span>
              : <span className="h-12 w-12 @xl:h-14 @xl:w-14 shrink-0 rounded-2xl bg-[#e7f5f0] text-[#008069] flex items-center justify-center dark:bg-emerald-950/40 dark:text-emerald-300"><FrontDeskIcon size={26} strokeWidth={1.9} /></span>}
            <div className="min-w-0">
              <h1 className="text-[21px] min-[400px]:text-[24px] @xl:text-[30px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white leading-tight truncate">{setup.settings.business_name || workspace.orgName || 'Front Desk'}</h1>
              <p className="text-[13.5px] @xl:text-[15px] text-[#4a5672] dark:text-slate-400 truncate"><span className="hidden min-[400px]:inline">Front Desk <span aria-hidden className="mx-1 text-[#c0c8d8]">•</span> </span>{todayLabel}</p>
            </div>
            {/* Phones: the tabs are in the bottom bar; Setup is this button */}
            {canManage && (
              <button type="button" onClick={() => go(tab === 'setup' ? 'counter' : 'setup')} aria-label={tab === 'setup' ? 'Close setup' : 'Setup'} aria-pressed={tab === 'setup'}
                className={`md:hidden ml-auto shrink-0 h-11 w-11 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${tab === 'setup' ? 'border-[#008069] bg-[#008069] text-white dark:border-emerald-500 dark:bg-emerald-600 dark:text-white' : 'border-[#e3e8f2] dark:border-slate-700 bg-white dark:bg-[#111b21] text-[#4a5672] dark:text-slate-300'}`}>
                <Settings2 size={20} />
              </button>
            )}
          </div>
          <div role="tablist" aria-label="Front Desk" className="max-md:hidden flex w-full @6xl:w-auto overflow-x-auto no-scrollbar rounded-2xl bg-white dark:bg-[#111b21] border border-[#e3e8f2] dark:border-slate-800 p-1 shadow-[0_1px_2px_rgba(14,27,61,0.04)]">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => go(id)}
                className={`flex-auto @6xl:flex-none min-w-fit inline-flex flex-col @xl:flex-row items-center justify-center gap-0.5 @xl:gap-2 h-[52px] @xl:h-11 px-1 @xl:px-4 rounded-xl text-[11.5px] min-[400px]:text-[12.5px] @xl:text-[15px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${tab === id ? 'bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300' : 'text-[#4a5672] dark:text-slate-300 hover:text-[#0E1B3D] hover:bg-[#f4f6fa] dark:hover:text-white dark:hover:bg-slate-800'}`}>
                <Icon size={18} className="shrink-0" /> <span className="truncate max-w-full">{label}</span>
              </button>
            ))}
          </div>
        </header>

        {/* Phones: Reviews and Team are not in the bottom bar, so managers reach them here */}
        {canTeam && (
          <div className="md:hidden flex gap-2 overflow-x-auto no-scrollbar -mt-1">
            {([['reviews', 'Reviews', Star], ['team', 'Team', Users]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" onClick={() => go(tab === id ? 'counter' : id)} aria-pressed={tab === id}
                className={`shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border text-[13.5px] font-semibold cursor-pointer ${tab === id ? 'border-[#008069] bg-[#008069] text-white dark:border-emerald-500 dark:bg-emerald-600 dark:text-white' : 'border-[#e3e8f2] dark:border-slate-700 bg-white dark:bg-[#111b21] text-[#4a5672] dark:text-slate-300'}`}>
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
        )}

        {tab === 'setup' && canManage && <SalonSetupTab key={setupSection} orgId={workspace.orgId} setup={setup} onChange={setSetup} flash={flash} initialSection={setupSection} canSwitchAppointments={can(workspace.me, 'settings.manage')} />}
        {/* Nothing is sent from a template until the business sets its templates up */}
        {tab === 'counter' && canManage && setup.services.length > 0 && templatesSetUp < templatesNeeded && (
          <div className={`${card} px-4 @xl:px-5 py-3.5 flex flex-col @xl:flex-row @xl:items-center gap-3`}>
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <span className="h-9 w-9 shrink-0 rounded-xl bg-[#f4f6fa] dark:bg-slate-800 text-[#0E1B3D] dark:text-white flex items-center justify-center"><FileText size={18} /></span>
              <p className="text-[14px] text-[#4a5672] dark:text-slate-300"><span className="font-bold text-[#0E1B3D] dark:text-white">WhatsApp templates: {templatesSetUp} of {templatesNeeded} set up.</span> {takes ? 'Bills, reminders and feedback' : 'Bills and feedback'} reach customers who haven&apos;t messaged you in 24 hours only once their template is set up.</p>
            </div>
            <button type="button" onClick={() => { setSetupSection('templates'); go('setup') }} className={`${secondaryButton} shrink-0`}>Set up templates</button>
          </div>
        )}
        {tab === 'counter' && (setup.services.length === 0
          ? (
            <div className={`${card} px-6 py-12 text-center`}>
              <span className="mx-auto h-14 w-14 rounded-2xl bg-[#f4f6fa] dark:bg-slate-800 text-[#4a5672] dark:text-slate-300 flex items-center justify-center"><Sparkles size={26} /></span>
              <h2 className="mt-4 text-[19px] font-extrabold text-[#0E1B3D] dark:text-white">Add your services to open the front desk</h2>
              <p className="mt-1 text-[15px] text-[#4a5672] dark:text-slate-400 max-w-md mx-auto">{canManage ? 'In Setup, pick your kind of business to add a starter list of services and team in one tap, or add your own. Change anything any time.' : 'Your manager needs to add services in Setup before the front desk can be used.'}</p>
              {canManage && <button type="button" onClick={() => go('setup')} className="mt-5 inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#0E1B3D] dark:bg-white text-white dark:text-[#0E1B3D] text-[15px] font-bold cursor-pointer"><Settings2 size={17} /> Go to Setup</button>}
            </div>
          )
          : takes
            ? <SalonCounter orgId={workspace.orgId} setup={setup} canWrite={can(workspace.me, 'records.write')} flash={flash} />
            : <WalkInCounter orgId={workspace.orgId} setup={setup} canWrite={can(workspace.me, 'records.write')} canVoid={canVoid} flash={flash} />)}
        {tab === 'team' && canTeam && <SalonTeam orgId={workspace.orgId} flash={flash} range={range} onRangeChange={setRange} onOpenReviews={() => go('reviews')} />}
        {tab === 'reviews' && canTeam && <SalonReviews orgId={workspace.orgId} flash={flash} range={range} onRangeChange={setRange} />}
        {tab === 'appointments' && takes && <SalonAppointments orgId={workspace.orgId} setup={setup} canWrite={can(workspace.me, 'records.write')} flash={flash} />}
        {tab === 'members' && <SalonMembers orgId={workspace.orgId} setup={setup} canManage={canManage} canReports={canTeam} canWrite={can(workspace.me, 'records.write')} flash={flash} range={range} onRangeChange={setRange} />}
        {tab === 'invoices' && <SalonInvoices orgId={workspace.orgId} canWrite={can(workspace.me, 'records.write')} canVoid={canVoid} flash={flash} range={range} onRangeChange={setRange} />}
      </div>
      <Toast toast={toast} />
    </div>
  )
}
