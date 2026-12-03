'use client'

/**
 * Sales Pipeline: the board, every deal in a list, today's follow-ups, reports and the stages.
 * The tab is in the address (?tab=), and ?deal=<id> opens a deal.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlarmClock, BarChart3, ClipboardList, Flame, KanbanSquare, LayoutDashboard, List, Loader2, Plus, Search, Settings2, TrendingUp, Wallet } from 'lucide-react'
import { announceConnectorBadges, announceConnectorTab, onTabRequest } from '@/lib/connector-nav'
import { followUpState } from '@/lib/pipeline/rules'
import { taskState } from '@/lib/pipeline/extras-rules'
import type { Task } from './deal-tasks'
import { resolveRange, type DateRange } from '@/lib/salon/ranges'
import { api, card, input, primaryButton, Toast, useToast, useWorkspace } from '../salon/ui'
import { DealSheet } from './deal-sheet'
import { NewDeal } from './new-deal'
import { PipelineBoard } from './pipeline-board'
import { PipelineFollowUps } from './pipeline-followups'
import { PipelineList } from './pipeline-list'
import { ImportDeals } from './import-deals'
import { PipelineReports } from './pipeline-reports'
import { PipelineSetup } from './pipeline-setup'
import { PipelineForms } from './pipeline-forms'
import { PipelineDashboard } from './pipeline-dashboard'
import { money, selectInput, type Deal, type PipelineData, type Stage } from './shared'

type Tab = 'board' | 'list' | 'follow-ups' | 'reports' | 'dashboard' | 'forms' | 'setup'
const TABS: Tab[] = ['board', 'list', 'follow-ups', 'reports', 'dashboard', 'forms', 'setup']
const BOARD_LIMIT = 500

const readParam = (name: string) => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name))

export function PipelineApp() {
  const { workspace, error: workspaceError } = useWorkspace()
  const { toast, flash } = useToast()
  const [data, setData] = useState<PipelineData | null>(null)
  const [deals, setDeals] = useState<Deal[]>([])
  const [truncated, setTruncated] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>(() => { const t = readParam('tab') as Tab; return TABS.includes(t) ? t : 'board' })
  const [openDeal, setOpenDeal] = useState<string | null>(() => readParam('deal'))
  const [creating, setCreating] = useState<{ stageId?: string | null } | null>(null)
  // A deal dropped on Lost opens with the reasons ready
  const [closingAs, setClosingAs] = useState<'won' | 'lost' | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [range, setRange] = useState<DateRange>(() => resolveRange('month'))
  const [boardFilter, setBoardFilter] = useState({ q: '', owner: '', priority: '' })
  // Open tasks (mine, or everyone's for people who see every deal): the Follow-ups tab and its count
  const [tasks, setTasks] = useState<Task[]>([])
  const [importing, setImporting] = useState(false)

  const orgId = workspace?.orgId

  const loadDeals = useCallback(async (org: string) => {
    const result = await api(`/api/pipeline/leads?organizationId=${org}&status=active&limit=${BOARD_LIMIT}`)
    setDeals(result.leads || []); setTruncated(Boolean(result.hasMore))
  }, [])

  const loadTasks = useCallback(async (org: string) => {
    try { setTasks((await api(`/api/pipeline/tasks?organizationId=${org}&status=open`)).tasks || []) } catch {}
  }, [])
  const taskChanged = useCallback((task: Task | null, id: string) => {
    setTasks((current) => current.flatMap((t) => (t.id === id ? (task && !task.done_at ? [task] : []) : [t])))
  }, [])

  useEffect(() => {
    if (!orgId) return
    loadTasks(orgId)
    ;(async () => {
      try {
        const [boot] = await Promise.all([api(`/api/pipeline?organizationId=${orgId}`), loadDeals(orgId)])
        setData({ orgId, stages: boot.stages, team: boot.team, currency: boot.currency || 'INR', me: boot.me })
      } catch (err: any) {
        setError(err.message)
      }
    })()
  }, [orgId, loadDeals])

  // The address follows the tab and the open deal, so Back and links work
  const scroller = useRef<HTMLDivElement>(null)
  const shown = useRef<Tab>(tab)
  useEffect(() => { shown.current = tab }, [tab])
  const go = useCallback((next: Tab) => {
    if (shown.current !== next) {
      const url = new URL(window.location.href)
      if (next === 'board') url.searchParams.delete('tab'); else url.searchParams.set('tab', next)
      window.history.pushState(window.history.state, '', url)
      scroller.current?.scrollTo({ top: 0 })
    }
    shown.current = next
    setTab(next)
  }, [])
  const showDeal = useCallback((id: string | null, closing: 'won' | 'lost' | null = null) => {
    setOpenDeal(id)
    setClosingAs(closing)
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('deal', id); else url.searchParams.delete('deal')
    window.history.replaceState(window.history.state, '', url)
  }, [])
  useEffect(() => {
    const back = () => {
      const t = readParam('tab') as Tab
      setTab(TABS.includes(t) ? t : 'board')
      setOpenDeal(readParam('deal'))
    }
    // The bottom bar (phones) opens tabs
    const stop = onTabRequest('pipeline', (next) => go(next as Tab))
    window.addEventListener('popstate', back)
    return () => { stop(); window.removeEventListener('popstate', back) }
  }, [go])

  // Tell the bottom bar which tab is showing, and how many follow-ups are due
  useEffect(() => { announceConnectorTab('pipeline', tab) }, [tab])
  const dueCount = useMemo(() => deals.filter((d) => ['overdue', 'today'].includes(followUpState(d.next_follow_up_at))).length
    + tasks.filter((t) => ['overdue', 'today'].includes(taskState(t))).length, [deals, tasks])
  useEffect(() => { announceConnectorBadges('pipeline', { 'follow-ups': dueCount }) }, [dueCount])

  // A changed deal: kept on the board while open, taken off once won, lost or on hold
  const updated = useCallback((deal: Deal) => {
    setDeals((current) => {
      const others = current.filter((d) => d.id !== deal.id)
      return deal.status === 'active' ? [deal, ...others] : others
    })
    setRefreshKey((k) => k + 1)
  }, [])
  const removed = useCallback((id: string) => {
    setDeals((current) => current.filter((d) => d.id !== id))
    setRefreshKey((k) => k + 1)
    showDeal(null)
  }, [showDeal])

  const move = async (deal: Deal, stageId: string) => {
    if (!data || deal.pipeline_stage_id === stageId) return
    const before = deals
    setDeals((current) => current.map((d) => (d.id === deal.id ? { ...d, pipeline_stage_id: stageId } : d)))
    try {
      const result = await api(`/api/pipeline/leads/${deal.id}`, { method: 'PATCH', body: JSON.stringify({ organizationId: data.orgId, pipeline_stage_id: stageId }) })
      updated(result.lead)
      flash('success', `Moved to ${data.stages.find((s) => s.id === stageId)?.name || 'the stage'}.`)
    } catch (err: any) {
      setDeals(before)
      flash('error', err.message)
    }
  }

  // Dropped on Won: closed at once (it can be reopened); on Lost: the deal opens to say why
  const closeFromBoard = async (deal: Deal, how: 'won' | 'lost') => {
    if (!data) return
    if (how === 'lost') { showDeal(deal.id, 'lost'); return }
    const before = deals
    setDeals((current) => current.filter((d) => d.id !== deal.id))
    try {
      const result = await api(`/api/pipeline/leads/${deal.id}`, { method: 'PATCH', body: JSON.stringify({ organizationId: data.orgId, status: 'won', reason: '' }) })
      updated(result.lead)
      flash('success', `${deal.title || 'Deal'} won. Well done!`)
    } catch (err: any) {
      setDeals(before)
      flash('error', err.message)
    }
  }

  const boardDeals = useMemo(() => {
    const q = boardFilter.q.trim().toLowerCase()
    const digits = q.replace(/\D/g, '')
    return deals.filter((d) => {
      if (boardFilter.priority && d.priority !== boardFilter.priority) return false
      if (boardFilter.owner === 'me' && d.assigned_to !== data?.me.id) return false
      if (boardFilter.owner === 'none' && d.assigned_to) return false
      if (boardFilter.owner && !['me', 'none'].includes(boardFilter.owner) && d.assigned_to !== boardFilter.owner) return false
      if (!q) return true
      const text = [d.title, d.contact?.name, d.contact?.company, d.product_service].filter(Boolean).join(' ').toLowerCase()
      return text.includes(q) || (digits.length >= 4 && String(d.contact?.phone || '').replace(/\D/g, '').includes(digits))
    })
  }, [deals, boardFilter, data?.me.id])

  if (workspaceError || error) {
    const off = /switched off/i.test(error)
    return (
      <div className="p-4 @container flex-1 overflow-y-auto bg-[#f6f8fc] dark:bg-[#0b141a]">
        <div className={`${card} max-w-xl mx-auto mt-6 p-6 text-center`}>
          <span className="mx-auto h-14 w-14 rounded-2xl bg-[#f4f6fa] dark:bg-slate-800 text-[#4a5672] flex items-center justify-center"><TrendingUp size={26} /></span>
          <p className={`mt-4 text-[15px] ${off ? 'text-[#0E1B3D] dark:text-white' : 'text-[#b91c1c]'}`}>{workspaceError || error}</p>
          {off && <a href="/dashboard/connectors" className={`${primaryButton} mt-5`}>Open Connectors</a>}
        </div>
      </div>
    )
  }
  if (!workspace || !data) return <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin text-[#008069]" size={30} /></div>

  const { me, currency } = data
  const canWrite = !me.readOnly
  const openValue = deals.reduce((sum, d) => sum + (Number(d.value) || 0), 0)
  const states = deals.map((d) => followUpState(d.next_follow_up_at))
  const taskStates = tasks.map((t) => taskState(t))
  const due = states.filter((s) => s === 'overdue' || s === 'today').length + taskStates.filter((s) => s === 'overdue' || s === 'today').length
  const overdue = states.filter((s) => s === 'overdue').length + taskStates.filter((s) => s === 'overdue').length

  const hot = deals.filter((d) => d.priority === 'high').length
  const tabs: { id: Tab; label: string; icon: typeof List; badge?: number }[] = [
    { id: 'board', label: 'Board', icon: KanbanSquare },
    { id: 'list', label: 'List', icon: List },
    { id: 'follow-ups', label: 'Follow-ups', icon: AlarmClock, badge: due },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    // Admins and managers who see every deal: the whole team's numbers and the forms in one place
    ...(me.seeAll ? [{ id: 'dashboard' as const, label: 'Dashboard', icon: LayoutDashboard }] : []),
    ...(me.canManage ? [{ id: 'forms' as const, label: 'Forms', icon: ClipboardList }, { id: 'setup' as const, label: 'Stages', icon: Settings2 }] : []),
  ]
  // Phones: the bottom bar has Board, List, Follow-ups and Reports; these sit under the tiles
  const extraTabs = tabs.filter((t) => t.id === 'dashboard' || t.id === 'forms')
  const tile = 'min-w-0 rounded-2xl border border-[#e3e8f2] dark:border-slate-800 bg-white dark:bg-[#111b21] px-3.5 py-3 text-left'

  return (
    <div ref={scroller} className="@container flex-1 overflow-y-auto bg-[#f6f8fc] dark:bg-[#0b141a]">
      <div className={`${tab === 'board' ? 'max-w-[1600px]' : 'max-w-6xl'} mx-auto px-3 min-[400px]:px-4 @xl:px-6 py-4 @xl:py-6 space-y-4`}>
        <header className="space-y-3 @xl:space-y-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="max-[359px]:hidden h-11 w-11 @xl:h-12 @xl:w-12 shrink-0 rounded-2xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] dark:text-emerald-300 flex items-center justify-center"><TrendingUp size={22} /></span>
            <div className="min-w-0 flex-1">
              <h1 className="text-[21px] min-[400px]:text-[23px] @xl:text-[28px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white leading-tight truncate">Sales Pipeline</h1>
              <p className="max-[479px]:hidden text-[13.5px] @xl:text-[14.5px] text-[#4a5672] dark:text-slate-400 truncate">Every deal, from first message to won</p>
            </div>
            {/* Phones: the tabs are in the bottom bar; Stages is this button */}
            {me.canManage && (
              <button type="button" onClick={() => go(tab === 'setup' ? 'board' : 'setup')} aria-label={tab === 'setup' ? 'Close stages' : 'Stages'} aria-pressed={tab === 'setup'}
                className={`md:hidden shrink-0 h-11 w-11 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${tab === 'setup' ? 'border-[#008069] bg-[#e7f5f0] text-[#008069]' : 'border-[#e3e8f2] dark:border-slate-700 bg-white dark:bg-[#111b21] text-[#4a5672] dark:text-slate-300'}`}>
                <Settings2 size={20} />
              </button>
            )}
            {canWrite && <button type="button" onClick={() => setCreating({})} className={`${primaryButton} shrink-0 px-3.5`} aria-label="New deal"><Plus size={18} /><span className="max-[419px]:hidden">New deal</span></button>}
          </div>

          {/* The numbers that matter, one tap from the right screen */}
          <div className="grid grid-cols-3 gap-2 @xl:gap-3 @4xl:max-w-3xl">
            <button type="button" onClick={() => go('list')} className={tile}>
              <span className="flex items-center gap-1.5 text-[12px] @xl:text-[13px] font-semibold text-[#6B7894] truncate"><Wallet size={14} className="shrink-0" /> Open</span>
              <span className="block text-[17px] @xl:text-[21px] font-extrabold text-[#0E1B3D] dark:text-white leading-tight truncate">{money(openValue, currency, true)}</span>
              <span className="block text-[12px] text-[#8a94a8] truncate">{deals.length}{truncated ? '+' : ''} deal{deals.length === 1 ? '' : 's'}</span>
            </button>
            <button type="button" onClick={() => go('follow-ups')} className={`${tile} ${overdue ? 'border-[#f3c7c7] dark:border-red-900' : ''}`}>
              <span className="flex items-center gap-1.5 text-[12px] @xl:text-[13px] font-semibold text-[#6B7894] truncate"><AlarmClock size={14} className="shrink-0" /> Due</span>
              <span className={`block text-[17px] @xl:text-[21px] font-extrabold leading-tight ${overdue ? 'text-[#b91c1c]' : 'text-[#0E1B3D] dark:text-white'}`}>{due}</span>
              <span className="block text-[12px] text-[#8a94a8] truncate">{overdue ? `${overdue} overdue` : 'follow-ups today'}</span>
            </button>
            <button type="button" onClick={() => { setBoardFilter({ ...boardFilter, priority: boardFilter.priority === 'high' ? '' : 'high' }); go('board') }} className={`${tile} ${boardFilter.priority === 'high' ? 'border-[#008069]' : ''}`} aria-pressed={boardFilter.priority === 'high'}>
              <span className="flex items-center gap-1.5 text-[12px] @xl:text-[13px] font-semibold text-[#6B7894] truncate"><Flame size={14} className="shrink-0" /> Hot</span>
              <span className="block text-[17px] @xl:text-[21px] font-extrabold text-[#0E1B3D] dark:text-white leading-tight">{hot}</span>
              <span className="block text-[12px] text-[#8a94a8] truncate">{boardFilter.priority === 'high' ? 'showing only hot' : 'deals to push'}</span>
            </button>
          </div>

          {!!extraTabs.length && (
            <div className="md:hidden flex gap-2 overflow-x-auto -mx-1 px-1">
              {extraTabs.map(({ id, label, icon: Icon }) => (
                <button key={id} type="button" onClick={() => go(tab === id ? 'board' : id)} aria-pressed={tab === id}
                  className={`shrink-0 inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border text-[14px] font-semibold cursor-pointer ${tab === id ? 'border-[#008069] bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-[#e3e8f2] dark:border-slate-700 bg-white dark:bg-[#111b21] text-[#4a5672] dark:text-slate-300'}`}>
                  <Icon size={16} /> {label}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-col @6xl:flex-row @6xl:items-center gap-3">
          <div role="tablist" aria-label="Sales Pipeline" className="max-md:hidden inline-flex self-start shrink-0 rounded-2xl bg-white dark:bg-[#111b21] border border-[#e3e8f2] dark:border-slate-800 p-1 shadow-[0_1px_2px_rgba(14,27,61,0.04)]">
            {tabs.map(({ id, label, icon: Icon, badge }) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => go(id)}
                className={`relative inline-flex items-center justify-center gap-2 h-10 px-3.5 @4xl:px-4 rounded-xl text-[14px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${tab === id ? 'bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300' : 'text-[#4a5672] dark:text-slate-300 hover:text-[#0E1B3D] hover:bg-[#f4f6fa] dark:hover:text-white dark:hover:bg-slate-800'}`}>
                <Icon size={17} className="shrink-0" /> {label}
                {!!badge && <span className={`h-[18px] min-w-[18px] px-1 rounded-full text-[11px] font-bold inline-flex items-center justify-center ${overdue ? 'bg-[#b91c1c] text-white' : 'bg-[#008069] text-white'}`}>{badge}</span>}
              </button>
            ))}
          </div>
            {tab === 'board' && (
              <div className="flex-1 min-w-0 flex flex-col @xl:flex-row @6xl:justify-end gap-2">
              <div className="relative flex-1 min-w-0 @xl:max-w-sm">
                <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8a94a8]" />
                <input value={boardFilter.q} onChange={(e) => setBoardFilter({ ...boardFilter, q: e.target.value })} placeholder="Find a deal or customer" aria-label="Find a deal" className={`${input} pl-10 h-10 bg-white`} />
              </div>
              <div className="grid grid-cols-2 @xl:flex gap-2">
                {me.seeAll && (
                  <select value={boardFilter.owner} onChange={(e) => setBoardFilter({ ...boardFilter, owner: e.target.value })} aria-label="Whose deals" className={`${selectInput} @xl:w-[170px]`}>
                    <option value="">Everyone</option><option value="me">Mine</option><option value="none">No owner</option>
                    {data.team.map((m) => <option key={m.id} value={m.id}>{m.full_name || m.email}</option>)}
                  </select>
                )}
                <select value={boardFilter.priority} onChange={(e) => setBoardFilter({ ...boardFilter, priority: e.target.value })} aria-label="Priority" className={`${selectInput} @xl:w-[150px] ${me.seeAll ? '' : 'col-span-2'}`}>
                  <option value="">Priority</option><option value="high">Hot</option><option value="medium">Warm</option><option value="low">Cold</option>
                </select>
              </div>
            </div>
            )}
          </div>
        </header>

        {tab === 'board' && (
          <>
            <PipelineBoard data={data} deals={boardDeals} truncated={truncated} onOpen={(id) => showDeal(id)} onMove={move} onClose={closeFromBoard} onNew={(stageId) => setCreating({ stageId })} />
          </>
        )}
        {tab === 'list' && <PipelineList data={data} onOpen={(id) => showDeal(id)} refreshKey={refreshKey} onImport={() => setImporting(true)} />}
        {tab === 'follow-ups' && <PipelineFollowUps data={data} deals={deals} tasks={tasks} onOpen={(id) => showDeal(id)} onUpdated={updated} onTaskChanged={taskChanged} flash={flash} />}
        {tab === 'reports' && <PipelineReports key={refreshKey} data={data} range={range} onRangeChange={setRange} />}
        {tab === 'dashboard' && me.seeAll && <PipelineDashboard data={data} range={range} onRangeChange={setRange} />}
        {tab === 'forms' && me.canManage && <PipelineForms orgId={data.orgId} flash={flash} />}
        {tab === 'setup' && me.canManage && <PipelineSetup orgId={data.orgId} flash={flash} onStagesChange={(stages: Stage[]) => setData({ ...data, stages })} />}
      </div>

      {openDeal && <DealSheet key={openDeal} data={data} dealId={openDeal} startClosing={closingAs} onClose={() => showDeal(null)} onChanged={updated} onDeleted={removed} onTasksChanged={() => orgId && loadTasks(orgId)} flash={flash} />}
      {importing && <ImportDeals data={data} flash={flash} onClose={() => setImporting(false)} onDone={() => { if (orgId) { loadDeals(orgId).catch(() => {}); loadTasks(orgId) } setRefreshKey((k) => k + 1) }} />}
      {creating && (
        <NewDeal data={data} stageId={creating.stageId} onClose={() => setCreating(null)} flash={flash}
          onCreated={(deal) => { setCreating(null); updated(deal); showDeal(deal.id) }} />
      )}
      <Toast toast={toast} />
    </div>
  )
}
