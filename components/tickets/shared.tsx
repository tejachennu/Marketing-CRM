'use client'

/** Pieces shared by the Tickets page, the ticket panel and the inbox (owner, 30 Nov 2026: "improve the tickets flow"). */

import { Bot, Camera as Instagram, Flame, MessageCircle } from 'lucide-react'
import { HANDOFF_REASON_LABELS, readReason } from '@/lib/ai/knowledge-rules'
import { readTicketStatus, ticketChannel } from '@/lib/tickets/rules'

/** The layout's pop-up asks an open Tickets page to show a ticket (the page does not reload for it). */
export const OPEN_TICKET_EVENT = 'wama-open-ticket'

export interface TicketItem {
  id: string
  subject: string
  status: string
  created_at: string
  updated_at?: string | null
  conversation_id: string | null
  contact_id: string | null
  assigned_to: string | null
  reason?: string | null
  summary?: string | null
  priority?: string | null
  channel?: string | null
  ai_paused?: boolean | null
  first_reply_at?: string | null
  resolved_at?: string | null
  resolved_by?: string | null
  resolution_note?: string | null
  contacts?: { first_name: string | null; last_name: string | null; phone_number: string | null; email?: string | null } | null
}

export interface TicketTeamMember { id: string; name: string; canReply: boolean }
export interface TicketStage { id: string; name: string; position: number }

export interface TicketCounts {
  total: number; open: number; resolved: number; waiting: number; urgent: number; mine: number; unassigned: number; solvedToday: number
}

export const chipBase = 'inline-flex items-center gap-1 h-6 px-2 rounded-full text-[12px] font-semibold whitespace-nowrap'
export const greyChip = `${chipBase} bg-[#eef1f6] text-[#4a5672] dark:bg-slate-800 dark:text-slate-300`
export const redChip = `${chipBase} bg-[#fdf0f0] text-[#b91c1c] dark:bg-red-950/40 dark:text-red-300`
export const greenChip = `${chipBase} bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300`

export const personName = (team: TicketTeamMember[], id: string | null | undefined, me?: string | null) => {
  if (!id) return null
  if (id === me) return 'You'
  return team.find((m) => m.id === id)?.name || 'A teammate'
}

/** Why it came, urgent, whether the AI is paused, and whether it is on Instagram. */
export function TicketChips({ ticket, withChannel = true }: { ticket: TicketItem; withChannel?: boolean }) {
  const reason = readReason(ticket.reason)
  const open = readTicketStatus(ticket.status) === 'open'
  return (
    <>
      {ticket.priority === 'urgent' && open && <span className={redChip}><Flame size={12} /> Urgent</span>}
      {reason && <span className={greyChip}>{HANDOFF_REASON_LABELS[reason]}</span>}
      {withChannel && ticketChannel(ticket) === 'instagram' && <span className={greyChip}><Instagram size={12} /> Instagram</span>}
      {open && ticket.ai_paused && <span className={greyChip} title="The AI is not replying in this chat. It comes back on when you mark the ticket solved."><Bot size={12} /> AI paused</span>}
    </>
  )
}

/** A small WhatsApp or Instagram mark on the customer's picture (put it inside a `relative` box). */
export function ChannelBadge({ ticket }: { ticket: TicketItem }) {
  const ig = ticketChannel(ticket) === 'instagram'
  return (
    <span title={ig ? 'Instagram' : 'WhatsApp'} aria-label={ig ? 'Instagram' : 'WhatsApp'}
      className={`absolute -bottom-0.5 -right-0.5 h-[18px] w-[18px] rounded-full ring-2 ring-white dark:ring-[#111b21] flex items-center justify-center text-white ${ig ? 'bg-[#0E1B3D] dark:bg-slate-600' : 'bg-[#008069]'}`}>
      {ig ? <Instagram size={10} strokeWidth={2.5} /> : <MessageCircle size={10} strokeWidth={2.5} />}
    </span>
  )
}

/** Where the chat opens: the WhatsApp inbox or the Instagram one. */
export const chatLink = (ticket: TicketItem) => ticket.conversation_id
  ? `${ticketChannel(ticket) === 'instagram' ? '/dashboard/instagram' : '/dashboard'}?conversationId=${ticket.conversation_id}`
  : null
