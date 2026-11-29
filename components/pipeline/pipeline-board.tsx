'use client'

/**
 * The board: open deals in their stages.
 * - Wide screens: a column per stage. Drag a card to another stage, or onto Won / Lost at the bottom to close it.
 * - Phones: a row of stage buttons; the chosen stage's deals as a list with WhatsApp, Call and Move on each card
 *   (no sideways swiping through columns).
 */

import { useEffect, useState } from 'react'
import { ArrowRightLeft, CircleSlash, MessageCircle, Phone, Plus, Trophy } from 'lucide-react'
import { boardColumns } from '@/lib/pipeline/rules'
import { Avatar } from '../salon/ui'
import { FollowUpBadge, customerLine, money, personName, PriorityTag, waNumber, type Deal, type PipelineData } from './shared'

const PHONE_STAGE_KEY = 'wama-pipeline-stage'

export function PipelineBoard({ data, deals, onOpen, onMove, onNew, onClose, truncated }: {
  data: PipelineData
  deals: Deal[]
  onOpen: (id: string) => void
  onMove: (deal: Deal, stageId: string) => void
  onNew: (stageId: string) => void
  /** Dropped on Won or Lost (wide screens) */
  onClose: (deal: Deal, how: 'won' | 'lost') => void
  truncated: boolean
}) {
  const { stages, team, currency, me } = data
  const canWrite = !me.readOnly
  const columns = boardColumns(deals, stages)
  const ordered = columns.map((c) => c.stage)
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  // Phones: the stage being looked at (remembered on this device)
  const [phoneStage, setPhoneStage] = useState<string>('')
  useEffect(() => {
    let saved = ''
    try { saved = localStorage.getItem(PHONE_STAGE_KEY) || '' } catch {}
    setPhoneStage(ordered.some((s) => s.id === saved) ? saved : ordered[0]?.id || '')
  }, [ordered.map((s) => s.id).join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const pickStage = (id: string) => {
    setPhoneStage(id)
    try { localStorage.setItem(PHONE_STAGE_KEY, id) } catch {}
  }

  const dragged = deals.find((d) => d.id === dragging) || null
  const endDrag = () => { setDragging(null); setOver(null) }
  const drop = (target: string) => {
    const deal = dragged
    endDrag()
    if (!deal) return
    if (target === 'won' || target === 'lost') onClose(deal, target)
    else if (deal.pipeline_stage_id !== target) onMove(deal, target)
  }
  const dropZone = (target: string) => ({
    onDragOver: (e: React.DragEvent) => { if (dragging) { e.preventDefault(); setOver(target) } },
    onDragLeave: () => setOver((current) => (current === target ? null : current)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); drop(target) },
  })

  const owner = (deal: Deal) => (me.seeAll ? (deal.assigned_to
    ? <span title={personName(team, deal.assigned_to)}><Avatar name={personName(team, deal.assigned_to)} size={26} /></span>
    : <span title="No owner" aria-label="No owner" className="h-[26px] w-[26px] shrink-0 rounded-full border border-dashed border-[#c0c8d8] dark:border-slate-600" />) : null)

  const moveMenu = (deal: Deal, className: string) => canWrite && (
    <label onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className={className} title="Move to another stage">
      <ArrowRightLeft size={15} />
      <span className="@3xl:hidden">Move</span>
      <select aria-label={`Move ${deal.title || 'deal'} to`} value={deal.pipeline_stage_id || ''} onChange={(e) => onMove(deal, e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer w-full">
        {ordered.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
  )

  const phoneColumn = columns.find((c) => c.stage.id === phoneStage) || columns[0]
  const number = (deal: Deal) => waNumber(deal.contact)
  const quick = 'inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-[#e3e8f2] dark:border-slate-700 text-[13px] font-semibold text-[#0E1B3D] dark:text-slate-100 hover:border-[#8fcfbf] relative cursor-pointer'

  if (!columns.length) return <p className="text-[14.5px] text-[#4a5672]">No stages yet. A manager can add them in Stages.</p>

  return (
    <div className="space-y-2">
      {truncated && <p className="text-[13.5px] text-[#4a5672] dark:text-slate-400">Showing the first 500 open deals. Use the List to search all of them.</p>}

      {/* ── Phones and small screens: stage buttons, then that stage's deals ── */}
      <div className="@3xl:hidden space-y-3">
        <div role="tablist" aria-label="Stages" className="-mx-3 min-[400px]:-mx-4 px-3 min-[400px]:px-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {columns.map(({ stage, leads }) => {
            const on = stage.id === phoneColumn?.stage.id
            return (
              <button key={stage.id} type="button" role="tab" aria-selected={on} onClick={() => pickStage(stage.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full border text-[14px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${on ? 'border-[#008069] bg-[#008069] text-white' : 'border-[#e3e8f2] dark:border-slate-700 bg-white dark:bg-[#111b21] text-[#0E1B3D] dark:text-slate-200'}`}>
                {stage.name}
                <span className={`h-5 min-w-5 px-1.5 rounded-full text-[12px] font-bold inline-flex items-center justify-center ${on ? 'bg-white/25 text-white' : 'bg-[#eef1f6] dark:bg-slate-800 text-[#4a5672] dark:text-slate-300'}`}>{leads.length}</span>
              </button>
            )
          })}
        </div>
        {phoneColumn && (
          <section aria-label={phoneColumn.stage.name} className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <p className="text-[13.5px] text-[#4a5672] dark:text-slate-400"><span className="font-bold text-[#0E1B3D] dark:text-white">{phoneColumn.leads.length} deal{phoneColumn.leads.length === 1 ? '' : 's'}</span> · {money(phoneColumn.total, currency, true)}</p>
              {canWrite && <button type="button" onClick={() => onNew(phoneColumn.stage.id)} className="inline-flex items-center gap-1 h-9 px-3 rounded-lg text-[13.5px] font-bold text-[#008069] hover:bg-[#e7f5f0] cursor-pointer"><Plus size={16} /> Add here</button>}
            </div>
            {phoneColumn.leads.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[#d5ddeb] dark:border-slate-700 px-4 py-8 text-center text-[14px] text-[#6B7894]">No deals in {phoneColumn.stage.name} yet.</div>
            )}
            {phoneColumn.leads.map((deal) => (
              <article key={deal.id} className="bg-white dark:bg-[#111b21] rounded-2xl border border-[#e3e8f2] dark:border-slate-800 p-3.5 shadow-[0_1px_2px_rgba(14,27,61,0.04)]">
                <button type="button" onClick={() => onOpen(deal.id)} className="w-full text-left cursor-pointer">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15.5px] font-bold text-[#0E1B3D] dark:text-white leading-snug line-clamp-2 [overflow-wrap:anywhere]">{deal.title || 'Untitled deal'}</p>
                      <p className="text-[13.5px] text-[#6B7894] dark:text-slate-400 truncate">{customerLine(deal)}</p>
                    </div>
                    <span className="shrink-0 text-[16px] font-extrabold text-[#0E1B3D] dark:text-white">{deal.value == null ? <span className="text-[13px] font-semibold text-[#8a94a8]">No value</span> : money(deal.value, currency, true)}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    <FollowUpBadge at={deal.next_follow_up_at} compact />
                    <PriorityTag priority={deal.priority} />
                    <span className="ml-auto">{owner(deal)}</span>
                  </div>
                </button>
                <div className={`mt-3 grid ${canWrite ? 'grid-cols-3' : 'grid-cols-2'} gap-2`}>
                  {number(deal)
                    ? <a href={`https://wa.me/${number(deal)}`} target="_blank" rel="noreferrer" className={quick}><MessageCircle size={15} className="text-[#008069]" /> WhatsApp</a>
                    : <span className={`${quick} opacity-40 cursor-default`}><MessageCircle size={15} /> WhatsApp</span>}
                  {number(deal)
                    ? <a href={`tel:+${number(deal)}`} className={quick}><Phone size={15} /> Call</a>
                    : <span className={`${quick} opacity-40 cursor-default`}><Phone size={15} /> Call</span>}
                  {moveMenu(deal, quick)}
                </div>
              </article>
            ))}
          </section>
        )}
      </div>

      {/* ── Wide screens: columns ── */}
      <div className="hidden @3xl:flex gap-3 overflow-x-auto pb-3 overscroll-x-contain">
        {columns.map(({ stage, leads, total }) => (
          <section key={stage.id} aria-label={stage.name} {...dropZone(stage.id)}
            className={`shrink-0 w-[288px] rounded-2xl border transition-colors flex flex-col max-h-[calc(100dvh-280px)] min-h-[220px] ${over === stage.id ? 'border-[#008069] bg-[#e7f5f0] dark:bg-emerald-950/20' : 'border-[#e3e8f2] dark:border-slate-800 bg-[#eef1f6]/70 dark:bg-slate-900/40'}`}>
            <header className="flex items-center gap-2 px-3 pt-3 pb-2">
              <div className="min-w-0 flex-1">
                <h3 className="flex items-center gap-2 text-[14.5px] font-bold text-[#0E1B3D] dark:text-white">
                  <span className="truncate">{stage.name}</span>
                  <span className="shrink-0 h-5 min-w-5 px-1.5 rounded-full bg-white dark:bg-slate-800 text-[12px] font-bold text-[#4a5672] dark:text-slate-300 inline-flex items-center justify-center">{leads.length}</span>
                </h3>
                <p className="text-[12.5px] font-semibold text-[#6B7894]">{money(total, currency, true)}</p>
              </div>
              {canWrite && <button type="button" onClick={() => onNew(stage.id)} aria-label={`New deal in ${stage.name}`} className="h-8 w-8 shrink-0 rounded-lg flex items-center justify-center text-[#4a5672] hover:bg-white dark:hover:bg-slate-800 cursor-pointer"><Plus size={17} /></button>}
            </header>
            <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-2">
              {leads.length === 0 && <p className="px-2 py-6 text-center text-[13px] text-[#8a94a8]">{canWrite ? 'Drag a deal here' : 'No deals'}</p>}
              {leads.map((deal) => (
                <article key={deal.id} draggable={canWrite} onDragStart={(e) => { setDragging(deal.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={endDrag}
                  className={`group bg-white dark:bg-[#111b21] rounded-xl border border-[#e3e8f2] dark:border-slate-800 p-3 cursor-pointer hover:border-[#8fcfbf] hover:shadow-sm transition ${dragging === deal.id ? 'opacity-50' : ''}`}
                  onClick={() => onOpen(deal.id)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(deal.id) }} tabIndex={0} role="button" aria-label={`Open ${deal.title || 'deal'}`}>
                  <p className="text-[14.5px] font-bold text-[#0E1B3D] dark:text-white leading-snug line-clamp-2 [overflow-wrap:anywhere]">{deal.title || 'Untitled deal'}</p>
                  <p className="text-[13px] text-[#6B7894] dark:text-slate-400 truncate">{customerLine(deal)}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[15px] font-extrabold text-[#0E1B3D] dark:text-white truncate">{deal.value == null ? <span className="text-[13px] font-semibold text-[#8a94a8]">No value</span> : money(deal.value, currency)}</span>
                    <PriorityTag priority={deal.priority} />
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 min-h-7">
                    <FollowUpBadge at={deal.next_follow_up_at} compact />
                    <span className="ml-auto flex items-center gap-1">
                      {number(deal) && (
                        <a href={`https://wa.me/${number(deal)}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} aria-label={`WhatsApp ${deal.contact?.name || ''}`}
                          className="h-7 w-7 rounded-lg hidden group-hover:flex group-focus-within:flex items-center justify-center text-[#008069] hover:bg-[#e7f5f0]"><MessageCircle size={15} /></a>
                      )}
                      {moveMenu(deal, 'relative h-7 w-7 rounded-lg flex items-center justify-center text-[#6B7894] hover:bg-[#f4f6fa] dark:hover:bg-slate-800 cursor-pointer')}
                      {owner(deal)}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* While dragging: drop on Won or Lost to close the deal */}
      {dragged && canWrite && (
        <div className="hidden @3xl:grid fixed bottom-5 left-1/2 -translate-x-1/2 z-40 grid-cols-2 gap-3 w-[min(560px,calc(100%-2rem))]" aria-live="polite">
          <div {...dropZone('won')} className={`h-16 rounded-2xl border-2 border-dashed flex items-center justify-center gap-2 text-[15px] font-bold shadow-lg transition-colors ${over === 'won' ? 'border-[#008069] bg-[#008069] text-white' : 'border-[#8fcfbf] bg-white dark:bg-[#111b21] text-[#008069]'}`}>
            <Trophy size={18} /> Won
          </div>
          <div {...dropZone('lost')} className={`h-16 rounded-2xl border-2 border-dashed flex items-center justify-center gap-2 text-[15px] font-bold shadow-lg transition-colors ${over === 'lost' ? 'border-[#b91c1c] bg-[#b91c1c] text-white' : 'border-[#f3c7c7] bg-white dark:bg-[#111b21] text-[#b91c1c]'}`}>
            <CircleSlash size={18} /> Lost
          </div>
        </div>
      )}
    </div>
  )
}
