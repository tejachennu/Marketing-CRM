'use client'

/**
 * The Tickets page (owner, 30 Nov 2026: "improve the tickets flow", with a screenshot of the old page).
 *
 * The flow: a ticket comes in (the AI handed a chat over, a flow, the AI assistant, or a teammate raised it from a
 * chat) → it goes to whoever has the chat (or waits under "No one has it") → someone replies, right here in the
 * ticket panel → they mark it solved with a note → the AI answers that chat again (when the business wants).
 *
 * Tiles that filter (Need a reply, Urgent, No one has it / Open, Solved today), Open | Solved, the views as chips,
 * search, dates, and "Do first" order (urgent, then the longest waiting). Simple colours: red only for what
 * needs attention.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarRange, Check, CircleCheck, ExternalLink, Flame, Inbox, Loader2, MessageSquareReply, Search, Ticket, UserPlus, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { rangeLabel, resolveRange, type DateRange } from '@/lib/salon/ranges'
import { nextTicketId, readTicketStatus, readTicketView, TICKET_VIEW_LABELS, ticketCustomer, ticketTiming, type TicketView } from '@/lib/tickets/rules'
import { DateRangeFilter } from '../salon/date-range'
import { api, Avatar, card, input, primaryButton, Toast, useToast, useWorkspace } from '../salon/ui'
import { ChannelBadge, chatLink, OPEN_TICKET_EVENT, personName, TicketChips, type TicketCounts, type TicketItem, type TicketStage, type TicketTeamMember } from './shared'
import { TicketPanel } from './ticket-panel'

type Status = 'open' | 'resolved'
type Sort = 'queue' | 'newest'
interface Meta { team: TicketTeamMember[]; stages: TicketStage[]; can: { assign: boolean; write: boolean; seeAll: boolean }; me: string; pipeline: boolean }

const PAGE = 20
const pickedChip = 'border-[#008069] bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300'
const plainChip = 'border-[#d5ddeb] dark:border-slate-700 text-[#4a5672] dark:text-slate-300 hover:border-[#8fcfbf] bg-white dark:bg-[#111b21]'
const tileBase = 'min-w-0 rounded-2xl border bg-white dark:bg-[#111b21] px-3.5 py-3 text-left cursor-pointer transition-colors'

/** Is the page at least `min` pixels wide (the side menu takes some of the window)? */
function useWide(ref: React.RefObject<HTMLDivElement | null>, min = 1024) {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const check = () => setWide(el.clientWidth >= min)
    check()
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, min])
  return wide
}

/** The address keeps the list and the open ticket, so a reload or a pop-up link lands on the same place. */
function readAddress() {
  if (typeof window === 'undefined') return { status: 'open' as Status, view: 'all' as TicketView, ticket: null as string | null }
  const params = new URLSearchParams(window.location.search)
  return { status: readTicketStatus(params.get('status')) as Status, view: readTicketView(params.get('show')), ticket: params.get('ticket') }
}

export function TicketsApp() {
  const { workspace, error: workspaceError } = useWorkspace()
  const orgId = workspace?.orgId || null
  const { toast, flash } = useToast()
  const start = useMemo(readAddress, [])

  const [status, setStatus] = useState<Status>(start.status)
  const [view, setView] = useState<TicketView>(start.view)
  const [sort, setSort] = useState<Sort>('queue')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [range, setRange] = useState<DateRange | null>(null)
  const [showDates, setShowDates] = useState(false)
  const [tickets, setTickets] = useState<TicketItem[]>([])
  const [more, setMore] = useState(0)
  const [counts, setCounts] = useState<TicketCounts | null>(null)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<TicketItem | null>(null)
  const [solvingId, setSolvingId] = useState('')
  const [, setTick] = useState(0)
  const request = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const wide = useWide(root)
  // Read by the loader without making it run again
  const shown = useRef(0)
  shown.current = tickets.length
  const hasMeta = useRef(false)
  hasMeta.current = Boolean(meta)

  // Search after typing stops
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(q.trim()), 350)
    return () => window.clearTimeout(timer)
  }, [q])

  // "Waiting 25 min" moves on by itself
  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const params = useCallback((offset: number, limit = PAGE) => {
    const p = new URLSearchParams({ organizationId: orgId || '', view: 'list', status, offset: String(offset), limit: String(limit) })
    if (status === 'open') { p.set('show', view); p.set('sort', sort) }
    if (search) p.set('q', search)
    if (range) { p.set('from', range.from); p.set('to', range.to) }
    if (!hasMeta.current) p.set('meta', '1')
    return p
  }, [orgId, status, view, sort, search, range])

  const load = useCallback(async (quiet = false) => {
    if (!orgId) return
    const id = ++request.current
    if (!quiet) setLoading(true)
    try {
      const data = await api(`/api/tickets?${params(0, quiet ? Math.min(50, Math.max(PAGE, shown.current)) : PAGE)}`)
      if (id !== request.current) return
      setTickets(data.tickets || [])
      setMore(data.more || 0)
      setCounts(data.counts || null)
      if (data.team) setMeta({ team: data.team, stages: data.stages || [], can: data.can, me: data.me, pipeline: data.pipeline === true })
      setError('')
    } catch (err: any) {
      if (id === request.current && !quiet) setError(err.message)
    } finally {
      if (id === request.current) setLoading(false)
    }
  }, [orgId, params])

  useEffect(() => { load() }, [load])

  const loadMore = async () => {
    setLoadingMore(true)
    try {
      const data = await api(`/api/tickets?${params(tickets.length)}`)
      setTickets((list) => [...list, ...(data.tickets || []).filter((t: TicketItem) => !list.some((o) => o.id === t.id))])
      setMore(data.more || 0)
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setLoadingMore(false)
    }
  }

  // New and changed tickets show by themselves
  const quietLoad = useRef(load)
  quietLoad.current = load
  useEffect(() => {
    if (!orgId) return
    let timer: number | undefined
    const channel = supabase
      .channel(`tickets-page-${orgId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets', filter: `organization_id=eq.${orgId}` }, () => {
        window.clearTimeout(timer)
        timer = window.setTimeout(() => quietLoad.current(true), 800)
      })
      .subscribe()
    return () => { window.clearTimeout(timer); supabase.removeChannel(channel) }
  }, [orgId])

  // Keep the list and the open ticket in the address
  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    const set = (key: string, value: string | null) => (value ? p.set(key, value) : p.delete(key))
    set('status', status === 'resolved' ? 'resolved' : null)
    set('show', status === 'open' && view !== 'all' ? view : null)
    set('ticket', selected?.id || null)
    const next = `${window.location.pathname}${p.toString() ? `?${p}` : ''}`
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', next)
  }, [status, view, selected?.id])

  // A link or pop-up opened a ticket: fetch it
  const openById = useCallback((id: string) => {
    if (!orgId || !id) return
    api(`/api/tickets?organizationId=${orgId}&view=one&id=${encodeURIComponent(id)}`).then((data) => setSelected(data.ticket)).catch((err) => flash('error', err.message))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId])
  useEffect(() => { if (start.ticket) openById(start.ticket) }, [openById, start.ticket])
  useEffect(() => {
    const onOpen = (event: Event) => openById(String((event as CustomEvent).detail || ''))
    window.addEventListener(OPEN_TICKET_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_TICKET_EVENT, onOpen)
  }, [openById])

  const pick = (nextStatus: Status, nextView: TicketView = 'all') => {
    setStatus(nextStatus)
    setView(nextView)
  }

  const updated = (ticket: TicketItem) => {
    setTickets((list) => list.map((t) => (t.id === ticket.id ? { ...t, ...ticket } : t)))
    setSelected((s) => (s?.id === ticket.id ? { ...s, ...ticket } : s))
    // The counts follow on the next quiet reload
    window.setTimeout(() => quietLoad.current(true), 400)
  }

  const quickSolve = async (ticket: TicketItem) => {
    setSolvingId(ticket.id)
    try {
      const data = await api('/api/tickets', { method: 'PATCH', body: JSON.stringify({ ticketId: ticket.id, status: 'resolved' }) })
      updated({ ...ticket, ...data.ticket, contacts: ticket.contacts })
      flash('success', data.aiBackOn ? 'Ticket solved. The AI answers this chat again.' : 'Ticket solved.')
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setSolvingId('')
    }
  }

  const can = meta?.can || { assign: false, write: false, seeAll: false }
  const me = meta?.me || (workspace?.me?.id as string) || null
  const team = meta?.team || []
  const filtered = Boolean(search || range || (status === 'open' && view !== 'all'))
  const openIds = tickets.filter((t) => readTicketStatus(t.status) === 'open' || t.id === selected?.id).map((t) => t.id)
  const nextId = selected ? nextTicketId(openIds, selected.id) : null
  const views: TicketView[] = ['all', 'waiting', 'urgent', 'mine', ...(can.seeAll ? (['unassigned'] as TicketView[]) : []), 'not_answered']

  // "Do first": the ones still waiting for a reply, then the ones already answered (each in the server's order)
  const grouped = status === 'open' && sort === 'queue' && view !== 'waiting'
  const sections: { key: string; title: string | null; items: TicketItem[] }[] = grouped
    ? [
        { key: 'waiting', title: 'Need a reply', items: tickets.filter((t) => !t.first_reply_at) },
        { key: 'replied', title: 'Replied, still open', items: tickets.filter((t) => t.first_reply_at) },
      ].filter((g) => g.items.length)
    : [{ key: 'all', title: null, items: tickets }]
  const shownIds = sections.flatMap((g) => g.items.map((t) => t.id))

  // Wide screens: the up and down keys move through the list (not while typing)
  useEffect(() => {
    if (!wide) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const i = selected ? shownIds.indexOf(selected.id) : -1
      const next = event.key === 'ArrowDown' ? shownIds[i + 1] : shownIds[Math.max(0, i - 1)]
      const ticket = tickets.find((t) => t.id === next)
      if (ticket) { event.preventDefault(); setSelected(ticket) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (workspaceError) return <div className="p-6 text-[15px] text-[#b91c1c]">{workspaceError}</div>

  const tile = (active: boolean, attention: boolean) => `${tileBase} ${active ? 'border-[#008069] ring-1 ring-[#008069]' : attention ? 'border-[#f3c7c7] dark:border-red-900' : 'border-[#e3e8f2] dark:border-slate-800 hover:border-[#8fcfbf]'}`
  const tileNumber = (attention: boolean) => `block text-[20px] @xl:text-[24px] font-extrabold leading-tight ${attention ? 'text-[#b91c1c] dark:text-red-300' : 'text-[#0E1B3D] dark:text-white'}`
  const tileLabel = 'flex items-center gap-1.5 text-[12.5px] @xl:text-[13px] font-semibold text-[#6B7894] truncate'
  const tileHint = 'block text-[12px] text-[#8a94a8] truncate'
  const firstOpen = tickets.find((t) => readTicketStatus(t.status) === 'open') || tickets[0]

  const row = (ticket: TicketItem) => {
    const customer = ticketCustomer(ticket.contacts)
    const open = readTicketStatus(ticket.status) === 'open'
    const timing = ticketTiming(ticket)
    const owner = personName(team, ticket.assigned_to, me)
    const solvedBy = personName(team, ticket.resolved_by, me)
    const link = chatLink(ticket)
    const picked = selected?.id === ticket.id
    const urgent = open && ticket.priority === 'urgent'
    const who = open ? owner : solvedBy || owner
    return (
      <li key={ticket.id} className={`relative transition-colors ${picked ? 'bg-[#f1faf6] dark:bg-emerald-950/25' : 'hover:bg-[#fafbfd] dark:hover:bg-slate-800/30'}`}>
        {/* A green edge on the open ticket, a red one on urgent ones */}
        {(picked || urgent) && <span aria-hidden className={`absolute left-0 inset-y-0 w-[3px] ${picked ? 'bg-[#008069]' : 'bg-[#b91c1c]'}`} />}
        <div className="flex gap-3 px-3.5 @xl:px-4 py-3.5">
          <span className="relative shrink-0 self-start inline-flex mt-0.5"><Avatar name={customer} size={42} /><ChannelBadge ticket={ticket} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <button type="button" onClick={() => setSelected(ticket)} aria-current={picked ? 'true' : undefined} className="min-w-0 text-left cursor-pointer after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[#008069]">
                <span className={`block text-[15.5px] truncate text-[#0E1B3D] dark:text-white ${open && !ticket.first_reply_at ? 'font-extrabold' : 'font-bold'}`}>{customer}</span>
              </button>
              <span className={`shrink-0 text-[12.5px] whitespace-nowrap ${!open ? 'text-[#006d5b] dark:text-emerald-300 font-semibold' : timing.late ? 'text-[#b91c1c] dark:text-red-300 font-semibold' : 'text-[#6B7894]'}`}>{timing.text}</span>
            </div>
            <p className="text-[14.5px] leading-snug text-[#0E1B3D] dark:text-slate-200 line-clamp-2 [overflow-wrap:anywhere]">{ticket.subject}</p>
            {ticket.summary && ticket.summary !== ticket.subject && <p className="mt-0.5 text-[13.5px] text-[#6B7894] dark:text-slate-400 line-clamp-1 [overflow-wrap:anywhere]">AI summary: {ticket.summary}</p>}
            {!open && ticket.resolution_note && <p className="mt-0.5 text-[13.5px] text-[#006d5b] dark:text-emerald-300 line-clamp-2 [overflow-wrap:anywhere]">✓ {ticket.resolution_note}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <TicketChips ticket={ticket} withChannel={false} />
              <span className="inline-flex items-center gap-1.5 h-6 text-[12.5px] font-semibold text-[#4a5672] dark:text-slate-300 whitespace-nowrap">
                {who ? <Avatar name={who} size={20} /> : <UserPlus size={14} className="text-[#8a94a8]" />}
                {open ? (who ? (who === 'You' ? 'You have it' : who) : <span className="text-[#8a94a8]">No one has it</span>) : who ? `By ${who === 'You' ? 'you' : who}` : null}
              </span>
            </div>
          </div>
          {/* Wide lists without the side panel: open the chat or solve it without opening the ticket */}
          {!wide && (
            <div className="relative z-10 hidden @3xl:flex items-center gap-1.5 self-center">
              {link && <a href={link} title="Open the chat" aria-label={`Open the chat with ${customer}`} className="h-9 w-9 rounded-xl border border-[#e3e8f2] dark:border-slate-700 flex items-center justify-center text-[#4a5672] dark:text-slate-300 hover:bg-[#f4f6fa] dark:hover:bg-slate-800"><ExternalLink size={16} /></a>}
              {open && can.write && (
                <button type="button" onClick={() => quickSolve(ticket)} disabled={solvingId === ticket.id} title="Mark solved" aria-label={`Mark the ticket from ${customer} solved`}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#d5ddeb] dark:border-slate-700 text-[13.5px] font-semibold text-[#006d5b] dark:text-emerald-300 hover:bg-[#e7f5f0] dark:hover:bg-emerald-950/40 cursor-pointer disabled:opacity-50">
                  {solvingId === ticket.id ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Mark solved
                </button>
              )}
            </div>
          )}
        </div>
      </li>
    )
  }

  const list = loading && !tickets.length ? (
    <section className={`${card} overflow-hidden`} aria-busy="true" aria-label="Loading tickets">
      <ul className="divide-y divide-[#eef1f6] dark:divide-slate-800 animate-pulse">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex gap-3 px-4 py-4">
            <span className="h-[42px] w-[42px] rounded-full bg-[#eef1f6] dark:bg-slate-800 shrink-0" />
            <span className="flex-1 space-y-2 pt-1">
              <span className="block h-3.5 w-1/3 rounded bg-[#eef1f6] dark:bg-slate-800" />
              <span className="block h-3.5 w-4/5 rounded bg-[#eef1f6] dark:bg-slate-800" />
              <span className="block h-5 w-1/2 rounded-full bg-[#f4f6fa] dark:bg-slate-800/70" />
            </span>
          </li>
        ))}
      </ul>
    </section>
  ) : error ? (
    <div className={`${card} p-6 text-center space-y-3`}>
      <p className="text-[15px] text-[#b91c1c]">{error}</p>
      <button type="button" onClick={() => load()} className="text-[14.5px] font-semibold text-[#008069] hover:underline cursor-pointer">Try again</button>
    </div>
  ) : tickets.length === 0 ? (
    <div className={`${card} px-6 py-12 text-center`}>
      <span className="mx-auto h-14 w-14 rounded-full bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] flex items-center justify-center"><Check size={26} /></span>
      {filtered ? (
        <>
          <h2 className="mt-3 text-[17px] font-bold text-[#0E1B3D] dark:text-white">Nothing here</h2>
          <p className="mt-1 text-[14.5px] text-[#4a5672] dark:text-slate-400">No {status === 'open' ? 'open' : 'solved'} ticket matches{view !== 'all' && status === 'open' ? ` “${TICKET_VIEW_LABELS[view]}”` : ''}.</p>
          <button type="button" onClick={() => { setQ(''); setRange(null); setView('all'); setShowDates(false) }} className="mt-3 text-[14.5px] font-semibold text-[#008069] hover:underline cursor-pointer">Show every {status === 'open' ? 'open' : 'solved'} ticket</button>
        </>
      ) : status === 'open' ? (
        <>
          <h2 className="mt-3 text-[17px] font-bold text-[#0E1B3D] dark:text-white">All caught up</h2>
          <p className="mt-1 text-[14.5px] text-[#4a5672] dark:text-slate-400 max-w-md mx-auto">No customer is waiting for your team. A ticket comes here when the AI hands a chat over, or when someone raises one from a chat.</p>
        </>
      ) : (
        <>
          <h2 className="mt-3 text-[17px] font-bold text-[#0E1B3D] dark:text-white">No solved tickets yet</h2>
          <p className="mt-1 text-[14.5px] text-[#4a5672] dark:text-slate-400">Tickets your team marks solved are kept here, with what they did.</p>
        </>
      )}
    </div>
  ) : (
    <section className={`${card} overflow-hidden`} aria-busy={loading}>
      {sections.map((group) => (
        <div key={group.key}>
          {group.title && (
            <h2 className="flex items-center justify-between px-4 py-2 bg-[#f9fafc] dark:bg-slate-900/60 border-b border-[#eef1f6] dark:border-slate-800 text-[12.5px] font-bold uppercase tracking-wide text-[#6B7894]">
              <span>{group.title}</span><span className="tabular-nums">{group.items.length}{more > 0 ? '+' : ''}</span>
            </h2>
          )}
          <ul className="divide-y divide-[#eef1f6] dark:divide-slate-800 border-b last:border-b-0 border-[#eef1f6] dark:border-slate-800">{group.items.map(row)}</ul>
        </div>
      ))}
      {more > 0 && (
        <div className="border-t border-[#eef1f6] dark:border-slate-800 p-3 flex justify-center">
          <button type="button" onClick={loadMore} disabled={loadingMore} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[14.5px] font-semibold text-[#008069] hover:bg-[#e7f5f0] dark:hover:bg-emerald-950/40 cursor-pointer disabled:opacity-50">
            {loadingMore && <Loader2 size={16} className="animate-spin" />} Show {Math.min(more, PAGE)} more
          </button>
        </div>
      )}
    </section>
  )

  const panel = (inline: boolean) => selected && orgId ? (
    <TicketPanel orgId={orgId} ticket={selected} team={team} stages={meta?.stages || []} me={me} can={can} pipeline={meta?.pipeline === true} nextId={nextId} inline={inline}
      onClose={() => setSelected(null)}
      onUpdated={(ticket) => updated(ticket)}
      onOpen={(id) => { const t = tickets.find((x) => x.id === id); if (t) setSelected(t) }}
      flash={flash} />
  ) : null

  return (
    <div ref={root} className={`@container h-full bg-[#f6f8fc] dark:bg-[#0b141a] ${wide ? 'overflow-hidden' : 'overflow-y-auto'}`}>
      {/* Wide: one screen like WhatsApp Web (the list scrolls by itself, the ticket always fits). Else the page scrolls. */}
      <div className={wide ? 'h-full max-w-[1500px] mx-auto px-6 pt-6 pb-4 flex flex-col gap-4' : 'max-w-6xl mx-auto px-3 min-[400px]:px-4 @xl:px-6 pt-4 @xl:pt-6 pb-24 md:pb-8 space-y-4'}>
        <header className="flex items-center gap-3 min-w-0">
          <span className="max-[359px]:hidden h-11 w-11 @xl:h-12 @xl:w-12 shrink-0 rounded-2xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] dark:text-emerald-300 flex items-center justify-center"><Ticket size={22} /></span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[21px] min-[400px]:text-[23px] @xl:text-[28px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white leading-tight">Tickets</h1>
            <p className="text-[13.5px] @xl:text-[14.5px] text-[#4a5672] dark:text-slate-400">Customers your team must sort out. Reply, then mark it solved.</p>
          </div>
        </header>

        {/* The numbers, each one opens its list */}
        <div className="grid grid-cols-2 @3xl:grid-cols-4 gap-2 @xl:gap-3">
          <button type="button" onClick={() => pick('open', 'waiting')} aria-pressed={status === 'open' && view === 'waiting'} className={tile(status === 'open' && view === 'waiting', !!counts?.waiting)}>
            <span className={tileLabel}><MessageSquareReply size={14} className="shrink-0" /> Need a reply</span>
            <span className={tileNumber(!!counts?.waiting)}>{counts ? counts.waiting : '–'}</span>
            <span className={tileHint}>{counts?.waiting ? 'customers waiting for you' : 'nobody is waiting'}</span>
          </button>
          <button type="button" onClick={() => pick('open', 'urgent')} aria-pressed={status === 'open' && view === 'urgent'} className={tile(status === 'open' && view === 'urgent', !!counts?.urgent)}>
            <span className={tileLabel}><Flame size={14} className="shrink-0" /> Urgent</span>
            <span className={tileNumber(!!counts?.urgent)}>{counts ? counts.urgent : '–'}</span>
            <span className={tileHint}>{counts?.urgent ? 'do these first' : 'none right now'}</span>
          </button>
          {can.seeAll ? (
            <button type="button" onClick={() => pick('open', 'unassigned')} aria-pressed={status === 'open' && view === 'unassigned'} className={tile(status === 'open' && view === 'unassigned', false)}>
              <span className={tileLabel}><UserPlus size={14} className="shrink-0" /> No one has it</span>
              <span className={tileNumber(false)}>{counts ? counts.unassigned : '–'}</span>
              <span className={tileHint}>{counts?.unassigned ? 'give them to someone' : `${counts?.open ?? 0} open in all`}</span>
            </button>
          ) : (
            <button type="button" onClick={() => pick('open', 'all')} aria-pressed={status === 'open' && view === 'all'} className={tile(status === 'open' && view === 'all', false)}>
              <span className={tileLabel}><Inbox size={14} className="shrink-0" /> Open</span>
              <span className={tileNumber(false)}>{counts ? counts.open : '–'}</span>
              <span className={tileHint}>given to you</span>
            </button>
          )}
          <button type="button" onClick={() => pick('resolved')} aria-pressed={status === 'resolved'} className={tile(status === 'resolved', false)}>
            <span className={tileLabel}><CircleCheck size={14} className="shrink-0" /> Solved today</span>
            <span className={tileNumber(false)}>{counts ? counts.solvedToday : '–'}</span>
            <span className={tileHint}>{counts ? `${counts.resolved} solved in all` : ''}</span>
          </button>
        </div>
        {/* Wide screens: the list and the open ticket side by side, like WhatsApp Web */}
        <div className={wide ? 'flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)_minmax(420px,480px)] gap-4' : ''}>
          <div className={`@container min-w-0 space-y-3 ${wide ? 'min-h-0 overflow-y-auto overscroll-contain pr-1 -mr-1 pb-2' : ''}`}>
            <section className={`${card} p-3 @xl:p-4 space-y-3`}>
              <div className="flex flex-wrap items-center gap-2.5">
                <div role="tablist" aria-label="Tickets" className="inline-flex self-start shrink-0 rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 p-1">
                  {([['open', 'Open', counts?.open], ['resolved', 'Solved', counts?.resolved]] as const).map(([key, label, n]) => (
                    <button key={key} type="button" role="tab" aria-selected={status === key} onClick={() => pick(key, key === 'open' ? view : 'all')}
                      className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[14px] font-semibold cursor-pointer transition-colors ${status === key ? 'bg-white dark:bg-[#111b21] text-[#006d5b] dark:text-emerald-300 shadow-[0_1px_2px_rgba(14,27,61,0.08)]' : 'text-[#4a5672] dark:text-slate-300 hover:text-[#0E1B3D] dark:hover:text-white'}`}>
                      {label}{typeof n === 'number' && <span className="text-[12.5px] font-bold text-[#8a94a8] tabular-nums">{n}</span>}
                    </button>
                  ))}
                </div>
                <div className="relative flex-1 min-w-[min(100%,220px)]">
                  <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8a94a8]" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a customer, number or words" aria-label="Find a ticket" className={`${input} h-10 pl-10 pr-9`} />
                  {q && <button type="button" onClick={() => setQ('')} aria-label="Clear the search" className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-[#8a94a8] hover:bg-[#f4f6fa] dark:hover:bg-slate-800 cursor-pointer"><X size={15} /></button>}
                </div>
                <div className="w-full @3xl:w-auto grid grid-cols-2 @3xl:flex gap-2">
                  <button type="button" onClick={() => setShowDates((v) => !v)} aria-expanded={showDates}
                    className={`inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl border text-[14px] font-semibold whitespace-nowrap cursor-pointer ${range ? pickedChip : plainChip} ${status === 'resolved' ? 'col-span-2' : ''}`}>
                    <CalendarRange size={16} className="shrink-0" /> <span className="truncate">{range ? rangeLabel(range) : 'Any day'}</span>
                  </button>
                  {status === 'open' && (
                    <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Order" className="h-10 min-w-0 px-3 pr-8 rounded-xl border border-[#d5ddeb] dark:border-slate-700 bg-white dark:bg-[#0b141a] text-base @xl:text-[14px] text-[#0E1B3D] dark:text-white cursor-pointer focus:outline-none focus:border-[#008069]">
                      <option value="queue">Do first</option>
                      <option value="newest">Newest first</option>
                    </select>
                  )}
                </div>
              </div>

              {status === 'open' && (
                <div role="radiogroup" aria-label="Show" className="flex gap-1.5 -mx-3 px-3 overflow-x-auto [scrollbar-width:none] @xl:mx-0 @xl:px-0 @xl:flex-wrap @xl:overflow-visible">
                  {views.map((key) => {
                    const n = counts ? ({ all: counts.open, waiting: counts.waiting, urgent: counts.urgent, mine: counts.mine, unassigned: counts.unassigned, not_answered: null } as Record<TicketView, number | null>)[key] : null
                    return (
                      <button key={key} type="button" role="radio" aria-checked={view === key} onClick={() => setView(key)}
                        className={`shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-[13.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${view === key ? pickedChip : plainChip}`}>
                        {TICKET_VIEW_LABELS[key]}{typeof n === 'number' && <span className="tabular-nums text-[12.5px] opacity-70">{n}</span>}
                      </button>
                    )
                  })}
                </div>
              )}

              {showDates && (
                <div className="space-y-2">
                  <DateRangeFilter value={range || resolveRange('week')} onChange={(next) => setRange(next)} loading={loading} />
                  {range && <button type="button" onClick={() => { setRange(null); setShowDates(false) }} className="text-[14px] font-semibold text-[#008069] hover:underline cursor-pointer">Show every day again</button>}
                </div>
              )}
            </section>

            {/* The tickets */}
            {list}
          </div>

          {wide && (
            <div className="min-h-0 h-full">
              {selected ? panel(true) : (
                <div className="h-full rounded-2xl border border-dashed border-[#d5ddeb] dark:border-slate-700 bg-white/70 dark:bg-[#111b21]/60 flex flex-col items-center justify-center text-center px-8">
                  <span className="h-14 w-14 rounded-2xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] flex items-center justify-center"><Ticket size={26} /></span>
                  <h2 className="mt-3 text-[17px] font-bold text-[#0E1B3D] dark:text-white">Pick a ticket</h2>
                  <p className="mt-1 text-[14.5px] text-[#4a5672] dark:text-slate-400 max-w-xs">Read the chat, reply and mark it solved, all here. The up and down keys move through the list.</p>
                  {firstOpen && <button type="button" onClick={() => setSelected(firstOpen)} className={`${primaryButton} mt-4`}>Start with {ticketCustomer(firstOpen.contacts).split(' ')[0]}</button>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {!wide && panel(false)}
      <Toast toast={toast} />
    </div>
  )
}
