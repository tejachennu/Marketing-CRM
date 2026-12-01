'use client'

/**
 * One ticket (owner, 30 Nov 2026: "improve the tickets flow", then "inka improve chyiu manchi design tho"). Everything
 * needed to finish it without leaving the page: what the customer needs, the chat's latest messages, a reply box
 * (inside WhatsApp's 24-hour window) with reply ideas from the AI, who has it, urgent, make a deal, the customer from
 * the business app in use (booking and bill, order, deal: ticket-customer.tsx), and "Mark solved" with a note of what
 * was done. After solving, "Next ticket" opens the one below.
 *
 * `inline`: wide screens show it beside the list (like WhatsApp Web); else it slides over the page (full screen on phones).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Briefcase, Check, ExternalLink, Flame, Loader2, Phone, RotateCcw, Send, Sparkles, UserCheck, X } from 'lucide-react'
import { getMessagePreview, getServiceWindow, type ChatMessageLike } from '@/lib/chat-message-format'
import { canTake, NOTE_MAX, readTicketStatus, ticketChannel, ticketCustomer, ticketTiming } from '@/lib/tickets/rules'
import { api, Avatar, primaryButton, secondaryButton } from '../salon/ui'
import { MakeDeal } from './make-deal'
import { TicketCustomerSection } from './ticket-customer'
import { ChannelBadge, chatLink, greenChip, greyChip, personName, redChip, TicketChips, type TicketItem, type TicketStage, type TicketTeamMember } from './shared'

// Instagram: 24 hours, 7 days once Meta approves Human Agent (same setting as lib/instagram/rules.ts)
const IG_WINDOW_MS = (process.env.NEXT_PUBLIC_INSTAGRAM_HUMAN_AGENT === 'on' ? 7 * 24 : 24) * 3600_000

type Message = ChatMessageLike

const selectClass = 'h-10 w-full px-3 pr-8 rounded-xl border border-[#d5ddeb] dark:border-slate-700 bg-white dark:bg-[#0b141a] text-base sm:text-[14.5px] text-[#0E1B3D] dark:text-white focus:outline-none focus:border-[#008069] focus:ring-2 focus:ring-[#008069]/15 cursor-pointer disabled:opacity-60'
const textArea = 'w-full px-3.5 py-2.5 rounded-xl border border-[#d5ddeb] dark:border-slate-700 bg-white dark:bg-[#0b141a] text-base sm:text-[15px] text-[#0E1B3D] dark:text-white placeholder:text-[#8a94a8] focus:outline-none focus:border-[#008069] focus:ring-2 focus:ring-[#008069]/15 resize-none'
const iconButton = 'h-10 w-10 shrink-0 rounded-xl border border-[#e3e8f2] dark:border-slate-700 flex items-center justify-center hover:bg-[#f4f6fa] dark:hover:bg-slate-800 cursor-pointer'
const sectionLabel = 'text-[12.5px] font-bold uppercase tracking-wide text-[#8a94a8]'

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

/** "Today", "Yesterday", "Mon 24 Nov": the day chips between messages. */
function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso)
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((start(now) - start(d)) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function TicketPanel({ orgId, ticket, team, stages, me, can, pipeline = false, nextId, inline = false, onClose, onUpdated, onOpen, flash }: {
  orgId: string
  ticket: TicketItem
  team: TicketTeamMember[]
  stages: TicketStage[]
  me: string | null
  can: { assign: boolean; write: boolean }
  /** The Sales Pipeline add-on is on: "Make a deal" shows */
  pipeline?: boolean
  /** The ticket below this one in the list (for "Next ticket" after solving) */
  nextId: string | null
  inline?: boolean
  onClose: () => void
  onUpdated: (ticket: TicketItem, info?: { aiBackOn?: boolean }) => void
  onOpen: (id: string) => void
  flash: (tone: 'success' | 'error', text: string) => void
}) {
  const customer = ticketCustomer(ticket.contacts)
  const firstName = customer.split(' ')[0]
  const open = readTicketStatus(ticket.status) === 'open'
  const isIg = ticketChannel(ticket) === 'instagram'
  const phone = String(ticket.contacts?.phone_number || '')
  const digits = isIg ? '' : phone.replace(/\D/g, '')
  const email = ticket.contacts?.email || ''
  const link = chatLink(ticket)
  const timing = ticketTiming(ticket)
  const owner = personName(team, ticket.assigned_to, me)
  const solvedBy = personName(team, ticket.resolved_by, me)

  const [messages, setMessages] = useState<Message[] | null>(null)
  const [chatError, setChatError] = useState('')
  const [reply, setReply] = useState('')
  const [ideas, setIdeas] = useState<string[] | null>(null)
  const [ideasError, setIdeasError] = useState('')
  const [note, setNote] = useState('')
  const [solving, setSolving] = useState(false)
  const [busy, setBusy] = useState('')
  const [makingDeal, setMakingDeal] = useState(false)
  const [justSolved, setJustSolved] = useState(false)
  const chatBox = useRef<HTMLDivElement>(null)
  const replyBox = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (inline) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !makingDeal) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, makingDeal, inline])

  const loadChat = useCallback(async () => {
    if (!ticket.conversation_id) { setMessages([]); return }
    try {
      const data = await api(`/api/messages?conversationId=${ticket.conversation_id}&limit=40`)
      setMessages(data.messages || [])
      setChatError('')
    } catch (err: any) {
      setChatError(err.message)
      setMessages([])
    }
  }, [ticket.conversation_id])

  useEffect(() => {
    setMessages(null); setReply(''); setNote(''); setSolving(false); setJustSolved(false); setIdeas(null); setIdeasError('')
    loadChat()
  }, [ticket.id, loadChat])
  // The latest message in sight, inside the chat box only (the panel stays at the top)
  useEffect(() => { const box = chatBox.current; if (box) box.scrollTop = box.scrollHeight }, [messages])
  // The reply box grows with the words, up to six lines
  useEffect(() => {
    const box = replyBox.current
    if (!box) return
    box.style.height = 'auto'
    box.style.height = `${Math.min(box.scrollHeight, 160)}px`
  }, [reply])

  const window24 = useMemo(() => getServiceWindow(messages || [], Date.now(), isIg ? IG_WINDOW_MS : undefined), [messages, isIg])
  const canReply = can.write && open && Boolean(ticket.conversation_id) && window24.state === 'open'

  const change = async (body: Record<string, unknown>, key: string, done?: string) => {
    setBusy(key)
    try {
      const data = await api('/api/tickets', { method: 'PATCH', body: JSON.stringify({ ticketId: ticket.id, ...body }) })
      const next = { ...ticket, ...data.ticket, contacts: ticket.contacts }
      onUpdated(next, { aiBackOn: data.aiBackOn })
      if (done) flash('success', done)
      return data
    } catch (err: any) {
      flash('error', err.message)
      return null
    } finally {
      setBusy('')
    }
  }

  const send = async () => {
    const text = reply.trim()
    if (!text || !ticket.conversation_id) return
    setBusy('send')
    try {
      const data = await api('/api/messages/send', {
        method: 'POST',
        body: JSON.stringify({ organizationId: orgId, conversationId: ticket.conversation_id, message: text, phoneNumber: phone, channel: 'whatsapp' }),
      })
      if (data.success === false || data.twilioSent === false) throw new Error(data.error || 'The message did not go. Open the chat and try again.')
      setReply('')
      setIdeas(null)
      if (data.message) setMessages((list) => [...(list || []), data.message])
      else loadChat()
      if (!ticket.first_reply_at) onUpdated({ ...ticket, first_reply_at: new Date().toISOString(), ai_paused: true })
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy('')
    }
  }

  /** Reply ideas from the AI, from the business's knowledge and this chat (the same as the inbox's). */
  const askIdeas = async () => {
    if (!ticket.conversation_id) return
    setBusy('ideas')
    setIdeasError('')
    try {
      const data = await api('/api/ai/copilot', { method: 'POST', body: JSON.stringify({ conversationId: ticket.conversation_id }) })
      const list = ((data.suggestions || []) as any[]).map((s) => (typeof s === 'string' ? s : String(s?.text || ''))).map((s) => s.trim()).filter(Boolean).slice(0, 3)
      setIdeas(list)
      if (!list.length) setIdeasError('No ideas this time. Write your own reply.')
    } catch (err: any) {
      setIdeasError(err.message)
      setIdeas([])
    } finally {
      setBusy('')
    }
  }

  const solve = async () => {
    const data = await change({ status: 'resolved', note }, 'solve')
    if (data) {
      setSolving(false)
      setJustSolved(true)
      flash('success', data.aiBackOn ? 'Ticket solved. The AI answers this chat again.' : 'Ticket solved.')
    }
  }

  const assignable = team.filter((m) => m.canReply || m.id === ticket.assigned_to)

  const body = (
    <div className={`relative h-full w-full flex flex-col min-w-0 bg-white dark:bg-[#111b21] ${inline ? 'rounded-2xl border border-[#e3e8f2] dark:border-slate-800 overflow-hidden shadow-[0_1px_2px_rgba(14,27,61,0.04)]' : 'md:max-w-[500px] md:border-l border-[#e3e8f2] dark:border-slate-800 shadow-2xl'}`}>
      {/* Who */}
      <header className={`border-b border-[#eef1f6] dark:border-slate-800 px-4 pb-3 ${inline ? 'pt-3.5' : 'pt-[max(0.75rem,env(safe-area-inset-top))]'}`}>
        <div className="flex items-center gap-3 min-w-0">
          <span className="relative shrink-0 self-center inline-flex">
            <Avatar name={customer} size={44} />
            <ChannelBadge ticket={ticket} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[17px] font-extrabold text-[#0E1B3D] dark:text-white truncate">{customer}</h2>
            <p className="text-[13px] text-[#6B7894] truncate">{isIg ? 'Instagram' : digits ? `+${digits}` : 'WhatsApp'}{email ? ` · ${email}` : ''}</p>
          </div>
          {digits && <a href={`tel:+${digits}`} aria-label={`Call ${customer}`} title="Call" className={`${iconButton} text-[#008069]`}><Phone size={18} /></a>}
          {link && <a href={link} aria-label="Open the chat" title="Open the chat" className={`${iconButton} text-[#4a5672] dark:text-slate-300`}><ExternalLink size={18} /></a>}
          <button type="button" onClick={onClose} aria-label={inline ? 'Close the ticket' : 'Close'} className="h-10 w-10 shrink-0 -mr-1.5 rounded-xl flex items-center justify-center text-[#6B7894] hover:bg-[#f4f6fa] dark:hover:bg-slate-800 cursor-pointer"><X size={20} /></button>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {open ? <span className={timing.late ? redChip : greyChip}>{timing.text}</span> : <span className={greenChip}><Check size={12} /> {timing.text}</span>}
          <TicketChips ticket={ticket} withChannel={false} />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain min-h-0">
        {/* What they need */}
        <section className="px-4 pt-4 space-y-2">
          <h3 className={sectionLabel}>What they need</h3>
          <blockquote className="border-l-[3px] border-[#8fcfbf] dark:border-emerald-700 pl-3 text-[16px] font-semibold leading-snug text-[#0E1B3D] dark:text-white [overflow-wrap:anywhere]">{ticket.subject}</blockquote>
          {ticket.summary && ticket.summary !== ticket.subject && (
            <p className="flex gap-2 rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 px-3 py-2.5 text-[14px] text-[#4a5672] dark:text-slate-300 [overflow-wrap:anywhere]">
              <Sparkles size={15} className="shrink-0 mt-0.5 text-[#008069]" /><span><span className="font-semibold text-[#0E1B3D] dark:text-white">AI summary: </span>{ticket.summary}</span>
            </p>
          )}
          {!open && (ticket.resolution_note || solvedBy) && (
            <div className="rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/30 px-3 py-2.5 text-[14px] text-[#0E1B3D] dark:text-slate-100">
              <span className="block text-[12.5px] font-bold text-[#006d5b] dark:text-emerald-300">{ticket.resolution_note ? `How it was solved${solvedBy ? ` · ${solvedBy}` : ''}` : `Solved by ${solvedBy === 'You' ? 'you' : solvedBy}`}</span>
              {ticket.resolution_note && <span className="whitespace-pre-line [overflow-wrap:anywhere]">{ticket.resolution_note}</span>}
            </div>
          )}
        </section>

        {/* Who has it, urgent */}
        <section className="px-4 pt-4">
          <div className="grid grid-cols-1 min-[420px]:grid-cols-[minmax(0,1fr)_auto] gap-2.5 items-end">
            <div className="min-w-0">
              <span className={`block ${sectionLabel} mb-1.5`}>Who has it</span>
              {can.assign && open ? (
                <select value={ticket.assigned_to || ''} disabled={busy === 'assign'} aria-label="Who has it"
                  onChange={(e) => change({ assignedTo: e.target.value || null }, 'assign', e.target.value ? 'Ticket given.' : 'Nobody has it now.')} className={selectClass}>
                  <option value="">No one yet</option>
                  {assignable.map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (you)` : m.name}</option>)}
                </select>
              ) : (
                <div className="flex items-center gap-2 min-h-10">
                  {owner && <Avatar name={owner} size={28} />}
                  <span className="text-[15px] font-semibold text-[#0E1B3D] dark:text-white">{owner || 'No one yet'}</span>
                  {can.write && canTake(ticket, me) && (
                    <button type="button" onClick={() => change({ assignedTo: me }, 'take', 'The ticket is yours.')} disabled={busy === 'take'} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300 text-[14px] font-bold cursor-pointer disabled:opacity-50">
                      {busy === 'take' ? <Loader2 size={15} className="animate-spin" /> : <UserCheck size={15} />} Take it
                    </button>
                  )}
                </div>
              )}
            </div>
            {can.write && open && (
              <button type="button" aria-pressed={ticket.priority === 'urgent'} disabled={busy === 'urgent'}
                onClick={() => change({ priority: ticket.priority === 'urgent' ? 'normal' : 'urgent' }, 'urgent')}
                className={`inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl border text-[14px] font-semibold cursor-pointer disabled:opacity-50 ${ticket.priority === 'urgent' ? 'border-[#f3c7c7] bg-[#fdf0f0] text-[#b91c1c] dark:border-red-900 dark:bg-red-950/30 dark:text-red-300' : 'border-[#d5ddeb] dark:border-slate-700 text-[#4a5672] dark:text-slate-300 hover:border-[#8fcfbf]'}`}>
                <Flame size={15} /> {ticket.priority === 'urgent' ? 'Urgent' : 'Mark urgent'}
              </button>
            )}
          </div>
        </section>

        {/* The customer from the business app in use: booking and bill, order, deal */}
        <TicketCustomerSection orgId={orgId} ticketId={ticket.id} firstName={firstName} labelClass={sectionLabel} />

        {/* The chat */}
        <section className="px-4 pt-4 pb-4">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <h3 className={sectionLabel}>The chat</h3>
            {link && <a href={link} className="text-[13.5px] font-semibold text-[#008069] hover:underline">Open the full chat</a>}
          </div>
          <div ref={chatBox} className="rounded-2xl bg-[#f4f6fa] dark:bg-[#0b141a] border border-[#eef1f6] dark:border-slate-800 px-2.5 py-3 space-y-1.5 max-h-[46vh] overflow-y-auto overscroll-contain">
            {messages === null && (
              <div className="space-y-2 animate-pulse" aria-label="Loading the chat">
                {[60, 75, 45].map((w, i) => <div key={i} className={`h-9 rounded-2xl bg-white dark:bg-slate-800 ${i === 1 ? 'ml-auto' : ''}`} style={{ width: `${w}%` }} />)}
              </div>
            )}
            {chatError && <p className="py-4 text-center text-[14px] text-[#b91c1c]">{chatError}</p>}
            {messages?.length === 0 && !chatError && <p className="py-6 text-center text-[14px] text-[#6B7894]">{ticket.conversation_id ? 'No messages yet.' : 'This ticket has no chat.'}</p>}
            {(messages || []).map((m, i, list) => {
              const mine = m.sender_type !== 'contact'
              const newDay = i === 0 || dayLabel(list[i - 1].created_at) !== dayLabel(m.created_at)
              return (
                <div key={m.id}>
                  {newDay && <div className="flex justify-center my-1.5"><span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-800 text-[11.5px] font-semibold text-[#6B7894] shadow-[0_1px_1px_rgba(14,27,61,0.06)]">{dayLabel(m.created_at)}</span></div>}
                  <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-[14.5px] leading-snug whitespace-pre-line [overflow-wrap:anywhere] shadow-[0_1px_1px_rgba(14,27,61,0.06)] ${mine ? 'bg-[#e7f5f0] dark:bg-emerald-950/50 text-[#0E1B3D] dark:text-slate-100 rounded-br-md' : 'bg-white dark:bg-slate-800 text-[#0E1B3D] dark:text-slate-100 rounded-bl-md'}`}>
                      {getMessagePreview(m) || 'Message'}
                      <span className="block text-right text-[11px] text-[#8a94a8] mt-0.5">{clock(m.created_at)}</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* Reply and finish */}
      <footer className="border-t border-[#eef1f6] dark:border-slate-800 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2.5 bg-white dark:bg-[#111b21]">
        {justSolved ? (
          <div className="space-y-2.5">
            <p className="flex items-center gap-2 text-[15px] font-bold text-[#006d5b] dark:text-emerald-300"><span className="h-7 w-7 rounded-full bg-[#e7f5f0] dark:bg-emerald-950/40 flex items-center justify-center"><Check size={16} /></span> Solved. Nice work.</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={onClose} className={secondaryButton}>Close</button>
              <button type="button" onClick={() => nextId && onOpen(nextId)} disabled={!nextId} className={primaryButton}>{nextId ? <>Next ticket <ArrowRight size={16} /></> : 'No more tickets'}</button>
            </div>
          </div>
        ) : solving ? (
          <div className="space-y-2.5">
            <label className="block">
              <span className="block text-[14px] font-semibold text-[#0E1B3D] dark:text-white mb-1">What did you do? <span className="font-normal text-[#6B7894]">(not a must)</span></span>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={NOTE_MAX} placeholder="Like: Sent a new bill, refund given" className={textArea} autoFocus />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setSolving(false)} className={secondaryButton}>Back</button>
              <button type="button" onClick={solve} disabled={busy === 'solve'} className={primaryButton}>{busy === 'solve' ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Mark solved</button>
            </div>
          </div>
        ) : open ? (
          <>
            {can.write && ticket.conversation_id && (canReply ? (
              <div className="space-y-2">
                {/* Reply ideas from the AI: a tap puts one in the box, to change before sending */}
                {ideas && ideas.length > 0 && (
                  <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] -mx-1 px-1" aria-label="Reply ideas">
                    {ideas.map((idea, i) => (
                      <button key={i} type="button" onClick={() => { setReply(idea); replyBox.current?.focus() }} title={idea}
                        className="shrink-0 w-[240px] text-left rounded-xl border border-[#8fcfbf] bg-[#e7f5f0] dark:bg-emerald-950/40 dark:border-emerald-800 px-3 py-2 text-[13.5px] leading-snug text-[#0E1B3D] dark:text-slate-100 cursor-pointer hover:border-[#008069]">
                        <span className="line-clamp-2">{idea}</span>
                      </button>
                    ))}
                  </div>
                )}
                {ideasError && <p className="text-[13px] text-[#6B7894]">{ideasError}</p>}
                <div className="flex items-end gap-2">
                  <button type="button" onClick={askIdeas} disabled={busy === 'ideas'} aria-label="Reply ideas from the AI" title="Reply ideas from the AI"
                    className="h-11 w-11 shrink-0 rounded-xl border border-[#d5ddeb] dark:border-slate-700 text-[#008069] flex items-center justify-center hover:bg-[#e7f5f0] dark:hover:bg-emerald-950/40 cursor-pointer disabled:opacity-60">
                    {busy === 'ideas' ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
                  </button>
                  <textarea ref={replyBox} value={reply} onChange={(e) => setReply(e.target.value)} rows={1} placeholder={`Reply to ${firstName}`} aria-label="Reply"
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send() }} className={`${textArea} flex-1 min-w-0 min-h-11`} />
                  <button type="button" onClick={send} disabled={!reply.trim() || busy === 'send'} aria-label="Send" className="h-11 w-11 shrink-0 rounded-xl bg-[#008069] hover:bg-[#006d5b] text-white flex items-center justify-center cursor-pointer disabled:opacity-50">
                    {busy === 'send' ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                  </button>
                </div>
              </div>
            ) : messages !== null && (
              <p className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800 px-3.5 py-2.5 text-[13.5px] text-[#4a5672] dark:text-slate-300">
                {isIg
                  ? 'The customer wrote too long ago for Instagram. You can reply as soon as they write again.'
                  : <>The customer wrote more than 24 hours ago, so WhatsApp only takes an approved template now. {link && <a href={link} className="font-semibold text-[#008069] hover:underline">Open the chat</a>} to send one.</>}
              </p>
            ))}
            {can.write && (
              <div className={`grid gap-2 ${pipeline ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {pipeline && <button type="button" onClick={() => setMakingDeal(true)} className={secondaryButton}><Briefcase size={16} /> Make a deal</button>}
                <button type="button" onClick={() => setSolving(true)} className={primaryButton}><Check size={16} /> Mark solved</button>
              </div>
            )}
            {!can.write && <p className="text-[13.5px] text-[#6B7894]">You can only view tickets.</p>}
          </>
        ) : can.write ? (
          <button type="button" onClick={() => change({ status: 'open' }, 'reopen', 'Ticket opened again.')} disabled={busy === 'reopen'} className={`${secondaryButton} w-full`}>
            {busy === 'reopen' ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />} Open it again
          </button>
        ) : null}
      </footer>

      {makingDeal && (
        <MakeDeal orgId={orgId} ticket={ticket} customer={customer} me={me} canAssign={can.assign} team={team} stages={stages}
          onClose={() => setMakingDeal(false)}
          onDone={({ resolved }) => {
            setMakingDeal(false)
            flash('success', resolved ? 'Deal made and the ticket solved.' : 'Deal made. It is in the Sales Pipeline.')
            if (resolved) { setJustSolved(true); onUpdated({ ...ticket, status: 'resolved', resolved_at: new Date().toISOString(), resolved_by: me, resolution_note: 'Made a deal' }) }
          }} />
      )}
    </div>
  )

  if (inline) return <section aria-label={`Ticket from ${customer}`} className="h-full min-h-0">{body}</section>
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Ticket from ${customer}`}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#0E1B3D]/30 cursor-default" />
      {body}
    </div>
  )
}
