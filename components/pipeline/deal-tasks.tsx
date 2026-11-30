'use client'

/**
 * Tasks on a deal (owner, 30 Nov 2026: "tasks and reminders"): "Call about the price", "Send the brochure", each with
 * a time and a person. A tick marks it done (noted in the deal's history); its time brings a pop-up reminder.
 * The same rows show in the Follow-ups tab next to the deals' follow-ups.
 */

import { useCallback, useEffect, useState } from 'react'
import { Calendar, Check, CheckSquare, Loader2, Mail, MessageCircle, Phone, Plus, Users, X } from 'lucide-react'
import { TASK_KIND_LABEL, TASK_KINDS, type TaskKind } from '@/lib/pipeline/extras-rules'
import { followUpPreset } from '@/lib/pipeline/rules'
import { api, input, primaryButton, secondaryButton } from '../salon/ui'
import { FollowUpBadge, personName, pickedChip, plainChip, selectInput, type Deal, type DealContact, type Me, type TeamMember } from './shared'

type Flash = (tone: 'success' | 'error', text: string) => void

export interface Task {
  id: string
  lead_id: string
  title: string
  kind: TaskKind
  due_at: string | null
  assigned_to: string | null
  created_by: string | null
  done_at: string | null
  done_by: string | null
  created_at: string
  deal?: { id: string; title: string | null; status?: string; contact: DealContact | null } | null
}

const KIND_ICON: Record<TaskKind, typeof Phone> = { call: Phone, whatsapp: MessageCircle, meeting: Users, email: Mail, todo: CheckSquare }

const PRESETS = [
  { id: 'today', label: 'Later today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: '3days', label: 'In 3 days' },
  { id: 'week', label: 'Next week' },
] as const

/** A date-and-time box's value, read as India time (and back). */
const toIst = (at: string | null) => (at ? new Date(Date.parse(at) + 5.5 * 3600_000).toISOString().slice(0, 16) : '')
const fromIst = (value: string) => (value ? new Date(`${value}:00+05:30`).toISOString() : null)

/** Who may tick, change or remove a task: managers, whoever it is for, and whoever made it. */
export const canChangeTask = (me: Me, task: Task) => !me.readOnly && (me.canAssign || task.assigned_to === me.id || task.created_by === me.id)

export function TaskRow({ task, team, me, showDeal, busy, onToggle, onRemove, onOpenDeal }: {
  task: Task
  team: TeamMember[]
  me: Me
  showDeal?: boolean
  busy?: boolean
  onToggle: (task: Task) => void
  onRemove?: (task: Task) => void
  onOpenDeal?: (dealId: string) => void
}) {
  const done = Boolean(task.done_at)
  const Icon = KIND_ICON[task.kind] || CheckSquare
  const mine = canChangeTask(me, task)
  const someoneElse = task.assigned_to && task.assigned_to !== me.id
  return (
    <div className="flex items-start gap-3">
      <button type="button" role="checkbox" aria-checked={done} disabled={!mine || busy} onClick={() => onToggle(task)}
        aria-label={done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
        className={`mt-0.5 h-7 w-7 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors ${done ? 'border-[#008069] bg-[#008069] text-white' : 'border-[#c0c8d8] dark:border-slate-600 hover:border-[#008069]'} ${mine ? 'cursor-pointer' : 'cursor-default opacity-70'}`}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : done ? <Check size={15} strokeWidth={3} /> : null}
      </button>
      <div className="min-w-0 flex-1">
        <p className={`text-[14.5px] font-semibold leading-snug [overflow-wrap:anywhere] ${done ? 'text-[#8a94a8] line-through' : 'text-[#0E1B3D] dark:text-white'}`}>{task.title}</p>
        <p className="mt-1 flex items-center gap-x-2 gap-y-1 flex-wrap text-[12.5px] text-[#6B7894]">
          <span className="inline-flex items-center gap-1"><Icon size={13} className="shrink-0" /> {TASK_KIND_LABEL[task.kind] || 'To do'}</span>
          {!done && task.due_at && <FollowUpBadge at={task.due_at} />}
          {!done && !task.due_at && <span>No time set</span>}
          {someoneElse && <span className="truncate max-w-full">For {personName(team, task.assigned_to)}</span>}
          {showDeal && task.deal && (
            <button type="button" onClick={() => onOpenDeal?.(task.deal!.id)} className="min-w-0 max-w-full truncate font-semibold text-[#008069] hover:text-[#006d5b] cursor-pointer">
              {[task.deal.contact?.name, task.deal.title].filter(Boolean).join(' · ') || 'Open the deal'}
            </button>
          )}
        </p>
      </div>
      {onRemove && mine && (
        <button type="button" onClick={() => onRemove(task)} disabled={busy} aria-label={`Remove "${task.title}"`} className="h-8 w-8 shrink-0 -mr-1 rounded-lg flex items-center justify-center text-[#8a94a8] hover:text-[#b91c1c] hover:bg-[#fdf0f0] dark:hover:bg-red-950/30 cursor-pointer"><X size={16} /></button>
      )}
    </div>
  )
}

export function NewTaskForm({ orgId, leadId, team, me, flash, onCreated, onCancel }: {
  orgId: string; leadId: string; team: TeamMember[]; me: Me; flash: Flash
  onCreated: (task: Task) => void; onCancel: () => void
}) {
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<TaskKind>('call')
  const [preset, setPreset] = useState<string>('tomorrow')
  const [picked, setPicked] = useState<string | null>(null)
  const [owner, setOwner] = useState<string>(me.id || '')
  const [busy, setBusy] = useState(false)

  const dueAt = preset === 'pick' ? picked : preset === 'none' ? null : followUpPreset(preset as any)
  const save = async () => {
    if (!title.trim()) return
    setBusy(true)
    try {
      const body: Record<string, unknown> = { organizationId: orgId, leadId, title, kind, due_at: dueAt }
      if (me.canAssign) body.assigned_to = owner || null
      const result = await api('/api/pipeline/tasks', { method: 'POST', body: JSON.stringify(body) })
      onCreated(result.task)
      flash('success', 'Task added.')
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy(false)
    }
  }

  const chip = (on: boolean) => `h-8 px-3 rounded-full border text-[13px] font-semibold cursor-pointer whitespace-nowrap ${on ? pickedChip : `${plainChip} bg-white dark:bg-transparent`}`
  return (
    <div className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 p-3 space-y-3">
      <input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save() }} maxLength={200} autoFocus
        placeholder="What needs doing? e.g. Call about the price" aria-label="What needs doing" className={input} />
      <div role="radiogroup" aria-label="Kind of task" className="flex flex-wrap gap-1.5">
        {TASK_KINDS.map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>{TASK_KIND_LABEL[k]}</button>)}
      </div>
      <div role="radiogroup" aria-label="When" className="flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] font-semibold text-[#4a5672] dark:text-slate-300 mr-1">When:</span>
        {PRESETS.map((p) => <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} onClick={() => setPreset(p.id)} className={chip(preset === p.id)}>{p.label}</button>)}
        <label className={`${chip(preset === 'pick')} relative inline-flex items-center gap-1.5`}>
          <Calendar size={13} /> {preset === 'pick' && picked ? new Date(picked).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : 'Pick'}
          <input type="datetime-local" aria-label="Pick a date and time" value={toIst(picked)} onChange={(e) => { setPicked(fromIst(e.target.value)); setPreset('pick') }}
            className="absolute inset-0 opacity-0 cursor-pointer w-full dark:[color-scheme:dark]" />
        </label>
        <button type="button" role="radio" aria-checked={preset === 'none'} onClick={() => setPreset('none')} className={chip(preset === 'none')}>No time</button>
      </div>
      {me.canAssign && team.length > 1 && (
        <label className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-[#4a5672] dark:text-slate-300 shrink-0">For:</span>
          <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Who does it" className={`${selectInput} h-10 flex-1 min-w-0`}>
            {team.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? `Me (${m.full_name || m.email})` : m.full_name || m.email}</option>)}
          </select>
        </label>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={`${secondaryButton} h-10`}>Cancel</button>
        <button type="button" onClick={save} disabled={busy || !title.trim() || (preset === 'pick' && !picked)} className={`${primaryButton} h-10`}>{busy && <Loader2 size={15} className="animate-spin" />}Add task</button>
      </div>
    </div>
  )
}

/** Toggle done / remove, shared by the deal sheet and the Follow-ups tab. */
export function useTaskActions(orgId: string, flash: Flash, onChanged: (task: Task | null, id: string) => void) {
  const [busy, setBusy] = useState<string | null>(null)
  const toggle = async (task: Task) => {
    setBusy(task.id)
    try {
      const result = await api('/api/pipeline/tasks', { method: 'PATCH', body: JSON.stringify({ organizationId: orgId, taskId: task.id, done: !task.done_at }) })
      onChanged({ ...task, ...result.task }, task.id)
      if (!task.done_at) flash('success', 'Done. Well done!')
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy(null)
    }
  }
  const remove = async (task: Task) => {
    setBusy(task.id)
    try {
      await api(`/api/pipeline/tasks?organizationId=${orgId}&taskId=${task.id}`, { method: 'DELETE' })
      onChanged(null, task.id)
      flash('success', 'Task removed.')
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy(null)
    }
  }
  return { busy, toggle, remove }
}

export function DealTasks({ orgId, deal, team, me, flash, onChanged }: {
  orgId: string
  deal: Deal
  team: TeamMember[]
  me: Me
  flash: Flash
  /** A task was added, ticked or removed (the history and the Follow-ups list follow) */
  onChanged: () => void
}) {
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const canWrite = !me.readOnly

  const load = useCallback(async () => {
    try {
      const result = await api(`/api/pipeline/tasks?organizationId=${orgId}&leadId=${deal.id}`)
      setTasks(result.tasks || [])
    } catch {
      setTasks([])
    }
  }, [orgId, deal.id])
  useEffect(() => { load() }, [load])

  const { busy, toggle, remove } = useTaskActions(orgId, flash, (task, id) => {
    setTasks((current) => (current || []).flatMap((t) => (t.id === id ? (task ? [task] : []) : [t])))
    onChanged()
  })

  const open = (tasks || []).filter((t) => !t.done_at)
  const done = (tasks || []).filter((t) => t.done_at)

  return (
    <section>
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-[13px] font-bold uppercase tracking-wide text-[#6B7894]">Tasks{open.length ? ` · ${open.length}` : ''}</h3>
        {canWrite && !adding && <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 h-8 px-2 -mr-2 rounded-lg text-[13.5px] font-semibold text-[#008069] hover:bg-[#e7f5f0] dark:hover:bg-emerald-950/30 cursor-pointer"><Plus size={15} /> Add a task</button>}
      </div>
      {adding && (
        <div className="mb-3">
          <NewTaskForm orgId={orgId} leadId={deal.id} team={team} me={me} flash={flash} onCancel={() => setAdding(false)}
            onCreated={(task) => { setTasks((current) => [task, ...(current || [])]); setAdding(false); onChanged() }} />
        </div>
      )}
      {tasks === null ? <div className="h-10 rounded-xl bg-[#f4f6fa] dark:bg-slate-800 animate-pulse" aria-hidden /> : open.length === 0 && !adding ? (
        <p className="text-[14px] text-[#6B7894]">{done.length ? 'All tasks done.' : 'No tasks. Add one to get a reminder when it is time.'}</p>
      ) : (
        <ul className="space-y-3">
          {open.map((task) => <li key={task.id}><TaskRow task={task} team={team} me={me} busy={busy === task.id} onToggle={toggle} onRemove={remove} /></li>)}
        </ul>
      )}
      {done.length > 0 && (
        <div className="mt-2.5">
          <button type="button" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} className="text-[13px] font-semibold text-[#6B7894] hover:text-[#0E1B3D] dark:hover:text-white cursor-pointer">{showDone ? 'Hide done' : `Done · ${done.length}`}</button>
          {showDone && <ul className="mt-2 space-y-3">{done.map((task) => <li key={task.id}><TaskRow task={task} team={team} me={me} busy={busy === task.id} onToggle={toggle} /></li>)}</ul>}
        </div>
      )}
    </section>
  )
}
