'use client'

/**
 * One ticket, opened from the Tickets page (owner, 30 Nov 2026: "improve the tickets flow"). Everything needed to
 * finish it without leaving the page: what the customer needs, the chat's latest messages, a reply box (inside
 * WhatsApp's 24-hour window), who has it, urgent, make a deal, and "Mark solved" with a note of what was done.
 * After solving, "Next ticket" opens the one below.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Briefcase, Check, ExternalLink, Flame, Loader2, Phone, RotateCcw, Send, UserCheck, X } from 'lucide-react'
import { getMessagePreview, getServiceWindow, type ChatMessageLike } from '@/lib/chat-message-format'
import { canTake, NOTE_MAX, readTicketStatus, ticketChannel, ticketCustomer, ticketTiming } from '@/lib/tickets/rules'
import { api, Avatar, primaryButton, secondaryButton } from '../salon/ui'
import { MakeDeal } from './make-deal'
import { chatLink, greenChip, greyChip, personName, redChip, TicketChips, type TicketItem, type TicketStage, type TicketTeamMember } from './shared'

// Instagram: 24 hours, 7 days once Meta approves Human Agent (same setting as lib/instagram/rules.ts)
const IG_WINDOW_MS = (process.env.NEXT_PUBLIC_INSTAGRAM_HUMAN_AGENT === 'on' ? 7 * 24 : 24) * 3600_000

interface Message extends ChatMessageLike { status?: string | null }

const selectClass = 'h-10 w-full px-3 pr-8 rounded-xl border border-[#d5ddeb] dark:border-slate-700 bg-white dark:bg-[#0b141a] text-base sm:text-[14.5px] text-[#0E1B3D] dark:text-white focus:outline-none focus:border-[#008069] focus:ring-2 focus:ring-[#008069]/15 cursor-pointer disabled:opacity-60'
const textArea = 'w-full px-3.5 py-2.5 rounded-xl border border-[#d5ddeb] dark:border-slate-700 bg-white dark:bg-[#0b141a] text-base sm:text-[15px] text-[#0E1B3D] dark:text-white placeholder:text-[#8a94a8] focus:outline-none focus:border-[#008069] focus:ring-2 focus:ring-[#008069]/15 resize-none'

const timeOf = (iso: string) => {
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return d.toLocaleString('en-IN', sameDay ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

export function TicketPanel({ orgId, ticket, team, stages, me, can, nextId, onClose, onUpdated, onOpen, flash }: {
  orgId: string
  ticket: TicketItem
  team: TicketTeamMember[]
  stages: TicketStage[]
  me: string | null
  can: { assign: boolean; write: boolean }
  /** The ticket below this one in the list (for "Next ticket" after solving) */
  nextId: string | null
  onClose: () => void
  onUpdated: (ticket: TicketItem, info?: { aiBackOn?: boolean }) => void
  onOpen: (id: string) => void
  flash: (tone: 'success' | 'error', text: string) => void
}) {
  const customer = ticketCustomer(ticket.contacts)
  const open = readTicketStatus(ticket.status) === 'open'
  const isIg = ticketChannel(ticket) === 'instagram'
  const phone = String(ticket.contacts?.phone_number || '')
  const digits = isIg ? '' : phone.replace(/\D/g, '')
  const link = chatLink(ticket)
  const timing = ticketTiming(ticket)
  const owner = personName(team, ticket.assigned_to, me)
  const solvedBy = personName(team, ticket.resolved_by, me)

  const [messages, setMessages] = useState<Message[] | null>(null)
  const [chatError, setChatError] = useState('')
  const [reply, setReply] = useState('')
  const [note, setNote] = useState('')
  const [solving, setSolving] = useState(false)
  const [busy, setBusy] = useState('')
  const [makingDeal, setMakingDeal] = useState(false)
  const [justSolved, setJustSolved] = useState(false)
  const chatBox = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !makingDeal) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, makingDeal])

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

  useEffect(() => { setMessages(null); setReply(''); setNote(''); setSolving(false); setJustSolved(false); loadChat() }, [ticket.id, loadChat])
  // The latest message in sight, inside the chat box only (the panel stays at the top)
  useEffect(() => { const box = chatBox.current; if (box) box.scrollTop = box.scrollHeight }, [messages])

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
      if (data.message) setMessages((list) => [...(list || []), data.message])
      else loadChat()
      if (!ticket.first_reply_at) onUpdated({ ...ticket, first_reply_at: new Date().toISOString(), ai_paused: true })
    } catch (err: any) {
      flash('error', err.message)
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

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Ticket from ${customer}`}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#0E1B3D]/30 cursor-default" />
      <div className="relative h-full w-full md:max-w-[480px] bg-[#f6f8fc] dark:bg-[#0b141a] md:border-l border-[#e3e8f2] dark:border-slate-800 shadow-2xl flex flex-col min-w-0">
        {/* Who */}
        <header className="bg-white dark:bg-[#111b21] border-b border-[#e3e8f2] dark:border-slate-800 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={customer} size={42} />
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] font-extrabold text-[#0E1B3D] dark:text-white truncate">{customer}</h2>
              <p className="text-[13px] text-[#6B7894] truncate">{isIg ? 'Instagram' : digits ? `+${digits} · WhatsApp` : 'WhatsApp'}</p>
            </div>
            {digits && <a href={`tel:+${digits}`} aria-label={`Call ${customer}`} className="h-10 w-10 shrink-0 rounded-xl border border-[#e3e8f2] dark:border-slate-700 flex items-center justify-center text-[#008069] hover:bg-[#e7f5f0] dark:hover:bg-emerald-950/40"><Phone size={18} /></a>}
            {link && <a href={link} aria-label="Open the chat" title="Open the chat" className="h-10 w-10 shrink-0 rounded-xl border border-[#e3e8f2] dark:border-slate-700 flex items-center justify-center text-[#4a5672] dark:text-slate-300 hover:bg-[#f4f6fa] dark:hover:bg-slate-800"><ExternalLink size={18} /></a>}
            <button type="button" onClick={onClose} aria-label="Close" className="h-10 w-10 shrink-0 -mr-1.5 rounded-xl flex items-center justify-center text-[#6B7894] hover:bg-[#f4f6fa] dark:hover:bg-slate-800 cursor-pointer"><X size={20} /></button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain min-h-0">
          <div className="p-4 space-y-3">
            {/* What they need */}
            <section className="rounded-2xl bg-white dark:bg-[#111b21] border border-[#e3e8f2] dark:border-slate-800 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {open ? <span className={timing.late ? redChip : greyChip}>{timing.text}</span> : <span className={greenChip}><Check size={12} /> {timing.text}</span>}
                <TicketChips ticket={ticket} />
              </div>
              <p className="text-[15.5px] font-bold text-[#0E1B3D] dark:text-white [overflow-wrap:anywhere]">&ldquo;{ticket.subject}&rdquo;</p>
              {ticket.summary && ticket.summary !== ticket.subject && <p className="text-[14px] text-[#4a5672] dark:text-slate-300 [overflow-wrap:anywhere]"><span className="font-semibold">AI summary:</span> {ticket.summary}</p>}
              {!open && (ticket.resolution_note || solvedBy) && (
                <div className="rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/30 px-3 py-2.5 text-[14px] text-[#0E1B3D] dark:text-slate-100">
                  <span className="block text-[12.5px] font-bold text-[#006d5b] dark:text-emerald-300">{ticket.resolution_note ? `How it was solved${solvedBy ? ` · ${solvedBy}` : ''}` : `Solved by ${solvedBy === 'You' ? 'you' : solvedBy}`}</span>
                  {ticket.resolution_note && <span className="whitespace-pre-line [overflow-wrap:anywhere]">{ticket.resolution_note}</span>}
                </div>
              )}
            </section>

            {/* Who has it, urgent */}
            <section className="rounded-2xl bg-white dark:bg-[#111b21] border border-[#e3e8f2] dark:border-slate-800 p-3.5 grid grid-cols-1 min-[420px]:grid-cols-[1fr_auto] gap-3 items-end">
              <div className="min-w-0">
                <span className="block text-[13px] font-semibold text-[#6B7894] mb-1">Who has it</span>
                {can.assign && open ? (
                  <select value={ticket.assigned_to || ''} disabled={busy === 'assign'} aria-label="Who has it"
                    onChange={(e) => change({ assignedTo: e.target.value || null }, 'assign', e.target.value ? 'Ticket given.' : 'Nobody has it now.')} className={selectClass}>
                    <option value="">No one yet</option>
                    {assignable.map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (you)` : m.name}</option>)}
                  </select>
                ) : (
                  <div className="flex items-center gap-2 min-h-10">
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
            </section>

            {/* The chat */}
            <section className="rounded-2xl bg-white dark:bg-[#111b21] border border-[#e3e8f2] dark:border-slate-800">
              <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-2">
                <h3 className="text-[14.5px] font-bold text-[#0E1B3D] dark:text-white">The chat</h3>
                {link && <a href={link} className="text-[13.5px] font-semibold text-[#008069] hover:underline">Open the full chat</a>}
              </div>
              <div ref={chatBox} className="px-3 pb-3 space-y-1.5 max-h-[46vh] overflow-y-auto overscroll-contain">
                {messages === null && <div className="py-8 flex justify-center"><Loader2 className="animate-spin text-[#008069]" size={22} /></div>}
                {chatError && <p className="py-4 text-center text-[14px] text-[#b91c1c]">{chatError}</p>}
                {messages?.length === 0 && !chatError && <p className="py-6 text-center text-[14px] text-[#6B7894]">{ticket.conversation_id ? 'No messages yet.' : 'This ticket has no chat.'}</p>}
                {(messages || []).map((m) => {
                  const mine = m.sender_type !== 'contact'
                  const text = getMessagePreview(m) || 'Message'
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-[14.5px] leading-snug whitespace-pre-line [overflow-wrap:anywhere] ${mine ? 'bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#0E1B3D] dark:text-slate-100 rounded-br-md' : 'bg-[#f4f6fa] dark:bg-slate-800 text-[#0E1B3D] dark:text-slate-100 rounded-bl-md'}`}>
                        {text}
                        <span className="block text-right text-[11.5px] text-[#8a94a8] mt-0.5">{timeOf(m.created_at)}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Reply and finish */}
        <footer className="bg-white dark:bg-[#111b21] border-t border-[#e3e8f2] dark:border-slate-800 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2.5">
          {justSolved ? (
            <div className="space-y-2.5">
              <p className="flex items-center gap-2 text-[15px] font-bold text-[#006d5b] dark:text-emerald-300"><Check size={18} /> Solved</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={onClose} className={secondaryButton}>Close</button>
                <button type="button" onClick={() => nextId && onOpen(nextId)} disabled={!nextId} className={primaryButton}>Next ticket <ArrowRight size={16} /></button>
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
                <div className="flex items-end gap-2">
                  <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={2} placeholder={`Reply to ${customer.split(' ')[0]}`} aria-label="Reply"
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send() }} className={`${textArea} flex-1 min-w-0`} />
                  <button type="button" onClick={send} disabled={!reply.trim() || busy === 'send'} aria-label="Send" className="h-11 w-11 shrink-0 rounded-xl bg-[#008069] hover:bg-[#006d5b] text-white flex items-center justify-center cursor-pointer disabled:opacity-50">
                    {busy === 'send' ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                  </button>
                </div>
              ) : messages !== null && (
                <p className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800 px-3.5 py-2.5 text-[13.5px] text-[#4a5672] dark:text-slate-300">
                  {isIg
                    ? 'The customer wrote too long ago for Instagram. You can reply as soon as they write again.'
                    : <>The customer wrote more than 24 hours ago, so WhatsApp only takes an approved template now. {link && <a href={link} className="font-semibold text-[#008069] hover:underline">Open the chat</a>} to send one.</>}
                </p>
              ))}
              {can.write && (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setMakingDeal(true)} className={secondaryButton}><Briefcase size={16} /> Make a deal</button>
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
      </div>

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
}
