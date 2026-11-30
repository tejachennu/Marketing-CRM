'use client'

/**
 * Reports → Month by month: what was won (or how many deals came in) each month, back to the first deal, so past deals
 * brought in with their real dates show where they belong. One series at a time (one axis), columns with a hover /
 * focus readout, the highest and the latest month labelled, and the same numbers as a table.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Table2 } from 'lucide-react'
import type { MonthRow } from '@/lib/pipeline/history'
import { card } from '../salon/ui'
import { money, pickedChip, plainChip } from './shared'

type Metric = 'won' | 'created'
type Span = 12 | 24 | 0

/** Round tick steps (1, 2, 5 × 10ⁿ) so the axis reads 0 / 50K / 100K. */
function ticksFor(max: number): number[] {
  if (max <= 0) return [0]
  const rough = max / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) || power * 10
  const ticks: number[] = []
  for (let t = 0; t <= max + step * 0.001; t += step) ticks.push(Math.round(t * 100) / 100)
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step)
  return ticks
}

export function MonthHistory({ rows, currency }: { rows: MonthRow[]; currency: string }) {
  const [metric, setMetric] = useState<Metric>('won')
  const [span, setSpan] = useState<Span>(12)
  const [table, setTable] = useState(false)
  const [active, setActive] = useState<number | null>(null)
  const [width, setWidth] = useState(600)
  const plot = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const box = plot.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    watch.observe(box)
    return () => watch.disconnect()
  }, [table])

  const shown = useMemo(() => (span ? rows.slice(-span) : rows), [rows, span])
  const valueOf = (row: MonthRow) => (metric === 'won' ? row.wonValue : row.created)
  const max = Math.max(0, ...shown.map(valueOf))
  const ticks = ticksFor(max)
  const top = ticks[ticks.length - 1] || 1
  const fmt = (value: number, short = true) => (metric === 'won' ? money(value, currency, short) : String(value))
  const hasAny = rows.some((row) => row.created || row.won || row.lost)

  // Labels under the columns: every month when there is room, else every 2nd / 3rd… (always the latest)
  const step = Math.max(1, Math.ceil((shown.length * 40) / Math.max(width, 1)))
  const peak = shown.reduce((best, row, i) => (valueOf(row) > valueOf(shown[best] || row) ? i : best), 0)
  const last = shown.length - 1
  const firstShown = last % step
  const totals = shown.reduce((sum, row) => ({ won: sum.won + row.won, value: sum.value + row.wonValue, lost: sum.lost + row.lost, created: sum.created + row.created }), { won: 0, value: 0, lost: 0, created: 0 })
  const chip = (on: boolean) => `h-8 px-3 rounded-full border text-[13px] font-semibold cursor-pointer whitespace-nowrap ${on ? pickedChip : `${plainChip} bg-white dark:bg-transparent`}`
  const tipRow = active !== null ? shown[active] : null

  return (
    <section className={`${card} p-4 @xl:p-5`}>
      <div className="flex flex-col @3xl:flex-row @3xl:items-start @3xl:justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[16px] font-extrabold text-[#0E1B3D] dark:text-white">Month by month</h3>
          <p className="text-[13px] text-[#6B7894]">
            {hasAny
              ? `${shown[0]?.label} to ${shown[last]?.label}: ${money(totals.value, currency, true)} won from ${totals.won} deal${totals.won === 1 ? '' : 's'}, ${totals.created} came in`
              : 'Past months show here once deals have their dates.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div role="radiogroup" aria-label="What to show" className="flex gap-1.5">
            <button type="button" role="radio" aria-checked={metric === 'won'} onClick={() => setMetric('won')} className={chip(metric === 'won')}>Won ({currency === 'INR' ? '₹' : currency})</button>
            <button type="button" role="radio" aria-checked={metric === 'created'} onClick={() => setMetric('created')} className={chip(metric === 'created')}>Deals in</button>
          </div>
          {rows.length > 12 && (
            <div role="radiogroup" aria-label="How far back" className="flex gap-1.5">
              {([12, 24, 0] as Span[]).filter((s) => !s || rows.length > s - 12).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={span === s} onClick={() => setSpan(s)} className={chip(span === s)}>{s ? `${s} months` : 'All'}</button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => setTable((v) => !v)} aria-pressed={table} className={`${chip(table)} inline-flex items-center gap-1.5`}><Table2 size={14} /> {table ? 'Chart' : 'Table'}</button>
        </div>
      </div>

      {!hasAny ? (
        <p className="mt-4 rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 px-3.5 py-3 text-[14px] text-[#4a5672] dark:text-slate-300">
          Bring in your old deals with the day they came in and the day they were won or lost: List → Import, or New deal → &quot;An old deal&quot;.
        </p>
      ) : table ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left min-w-[480px] text-[14px]">
            <thead>
              <tr className="border-b border-[#eef1f6] dark:border-slate-800 text-[12.5px] font-semibold text-[#6B7894]">
                <th className="py-2 pr-3">Month</th><th className="py-2 px-3 text-right">Came in</th><th className="py-2 px-3 text-right">Won</th><th className="py-2 px-3 text-right">Won value</th><th className="py-2 px-3 text-right">Lost</th><th className="py-2 pl-3 text-right">Win rate</th>
              </tr>
            </thead>
            <tbody>
              {[...shown].reverse().map((row) => (
                <tr key={row.month} className="border-b last:border-0 border-[#eef1f6] dark:border-slate-800 text-[#0E1B3D] dark:text-slate-200 tabular-nums">
                  <td className="py-2 pr-3 font-semibold whitespace-nowrap">{row.label}</td>
                  <td className="py-2 px-3 text-right">{row.created}</td>
                  <td className="py-2 px-3 text-right">{row.won}</td>
                  <td className="py-2 px-3 text-right font-bold whitespace-nowrap">{money(row.wonValue, currency)}</td>
                  <td className="py-2 px-3 text-right">{row.lost}</td>
                  <td className="py-2 pl-3 text-right">{row.winRate == null ? '—' : `${row.winRate}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          {/* The axis: round numbers, compact */}
          <div className="relative h-[180px] w-11 shrink-0 text-right text-[11.5px] tabular-nums text-[#6B7894]" aria-hidden>
            {ticks.map((t) => <span key={t} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(1 - t / top) * 100}%` }}>{fmt(t)}</span>)}
          </div>
          <div className="relative min-w-0 flex-1">
            <div ref={plot} className="relative h-[180px]" onPointerLeave={() => setActive(null)}>
              {ticks.map((t) => <div key={t} aria-hidden className={`absolute inset-x-0 h-px ${t === 0 ? 'bg-[#d5ddeb] dark:bg-slate-600' : 'bg-[#eef1f6] dark:bg-slate-800'}`} style={{ top: `${(1 - t / top) * 100}%` }} />)}
              <ol className="absolute inset-0 flex items-end">
                {shown.map((row, i) => {
                  const value = valueOf(row)
                  const height = top ? (value / top) * 100 : 0
                  const labelled = value > 0 && (i === peak || i === last)
                  return (
                    <li key={row.month} className="relative h-full flex-1 min-w-0">
                      <button type="button" aria-label={`${row.label}: ${money(row.wonValue, currency)} won from ${row.won} deal${row.won === 1 ? '' : 's'}, ${row.created} came in, ${row.lost} lost`}
                        onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                        className="absolute inset-0 flex items-end justify-center cursor-default focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#008069] rounded-md">
                        {labelled && (
                          <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11.5px] font-semibold tabular-nums text-[#0E1B3D] dark:text-white pointer-events-none" style={{ bottom: `calc(${height}% + 4px)` }}>{fmt(value)}</span>
                        )}
                        <span className={`block w-[min(24px,70%)] rounded-t-[4px] transition-colors ${active === i ? 'bg-[#006d5b] dark:bg-emerald-300' : 'bg-[#008069] dark:bg-[#00a884]'}`}
                          style={{ height: value > 0 ? `max(${height}%, 2px)` : 0 }} />
                      </button>
                    </li>
                  )
                })}
              </ol>
              {tipRow && (
                <div role="status" className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl border border-[#e3e8f2] dark:border-slate-700 bg-white dark:bg-[#111b21] px-3 py-2 shadow-lg shadow-[#0E1B3D]/10 text-[12.5px] whitespace-nowrap"
                  style={{ left: `clamp(80px, ${((active! + 0.5) / shown.length) * 100}%, calc(100% - 80px))`, top: 0 }}>
                  <p className="text-[#6B7894] font-semibold">{tipRow.label}</p>
                  <p className="text-[15px] font-extrabold text-[#0E1B3D] dark:text-white tabular-nums">{metric === 'won' ? money(tipRow.wonValue, currency) : `${tipRow.created} came in`}</p>
                  <p className="text-[#4a5672] dark:text-slate-300 tabular-nums">{tipRow.won} won · {tipRow.lost} lost{metric === 'won' ? ` · ${tipRow.created} came in` : ` · ${money(tipRow.wonValue, currency, true)} won`}{tipRow.winRate != null ? ` · ${tipRow.winRate}% win rate` : ''}</p>
                </div>
              )}
            </div>
            <ol className="mt-1.5 flex" aria-hidden>
              {shown.map((row, i) => {
                const [name, year] = row.label.split(' ')
                const show = i === last || (last - i) % step === 0
                return <li key={row.month} className="flex-1 min-w-0 text-center text-[11.5px] leading-tight text-[#6B7894] whitespace-nowrap">{show ? <>{name}{(name === 'Jan' || i === firstShown) && <span className="block text-[10.5px] text-[#8a94a8]">{year}</span>}</> : ''}</li>
              })}
            </ol>
          </div>
        </div>
      )}
    </section>
  )
}
