'use client'

/**
 * One series as columns over time (Reports → Month by month, Dashboard → sales day by day): a round-number axis, thin
 * green columns, the highest and the latest value labelled, a hover / focus readout, and every column a button with its
 * own words for screen readers. One axis only; the screens offer the same numbers as a table.
 */

import { useEffect, useRef, useState } from 'react'

export interface Column {
  key: string
  value: number
  /** Read out by screen readers: everything the tooltip says */
  aria: string
}

/** Round tick steps (1, 2, 5 × 10ⁿ) so the axis reads 0 / 50K / 100K. */
export function ticksFor(max: number): number[] {
  if (max <= 0) return [0]
  const rough = max / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) || power * 10
  const ticks: number[] = []
  for (let t = 0; t <= max + step * 0.001; t += step) ticks.push(Math.round(t * 100) / 100)
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step)
  return ticks
}

export function ColumnChart({ columns, format, tip, axisLabel, labelWidth = 40, height = 180 }: {
  columns: Column[]
  /** Short form for the axis and the labels on top of columns ("₹50K", "12") */
  format: (value: number) => string
  /** What the readout shows for the column under the pointer */
  tip: (index: number) => React.ReactNode
  /** The words under a column; called only for the columns that get one (every `step`-th counting back from the latest) */
  axisLabel: (index: number, step: number) => React.ReactNode
  /** About how wide one label under the columns is, to decide how many fit */
  labelWidth?: number
  height?: number
}) {
  const [active, setActive] = useState<number | null>(null)
  const [width, setWidth] = useState(600)
  const plot = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const box = plot.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    watch.observe(box)
    return () => watch.disconnect()
  }, [])

  const max = Math.max(0, ...columns.map((c) => c.value))
  const ticks = ticksFor(max)
  const top = ticks[ticks.length - 1] || 1
  const last = columns.length - 1
  const step = Math.max(1, Math.ceil((columns.length * labelWidth) / Math.max(width, 1)))
  const peak = columns.reduce((best, c, i) => (c.value > columns[best].value ? i : best), 0)
  // Labels on top only while the columns are wide enough to read them
  const labelTops = columns.length <= 40

  return (
    <div className="flex gap-2">
      <div className="relative w-11 shrink-0 text-right text-[11.5px] tabular-nums text-[#6B7894]" style={{ height }} aria-hidden>
        {ticks.map((t) => <span key={t} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(1 - t / top) * 100}%` }}>{format(t)}</span>)}
      </div>
      <div className="relative min-w-0 flex-1">
        <div ref={plot} className="relative" style={{ height }} onPointerLeave={() => setActive(null)}>
          {ticks.map((t) => <div key={t} aria-hidden className={`absolute inset-x-0 h-px ${t === 0 ? 'bg-[#d5ddeb] dark:bg-slate-600' : 'bg-[#eef1f6] dark:bg-slate-800'}`} style={{ top: `${(1 - t / top) * 100}%` }} />)}
          <ol className="absolute inset-0 flex items-end gap-[2px]">
            {columns.map((column, i) => {
              const size = (column.value / top) * 100
              const labelled = labelTops && column.value > 0 && (i === peak || i === last)
              return (
                <li key={column.key} className="relative h-full flex-1 min-w-0">
                  <button type="button" aria-label={column.aria}
                    onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                    className="absolute inset-0 flex items-end justify-center cursor-default focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#008069] rounded-md">
                    {labelled && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11.5px] font-semibold tabular-nums text-[#0E1B3D] dark:text-white pointer-events-none" style={{ bottom: `calc(${size}% + 4px)` }}>{format(column.value)}</span>}
                    <span className={`block w-[min(24px,80%)] rounded-t-[4px] transition-colors ${active === i ? 'bg-[#006d5b] dark:bg-emerald-300' : 'bg-[#008069] dark:bg-[#00a884]'}`} style={{ height: column.value > 0 ? `max(${size}%, 2px)` : 0 }} />
                  </button>
                </li>
              )
            })}
          </ol>
          {active !== null && columns[active] && (
            <div role="status" className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl border border-[#e3e8f2] dark:border-slate-700 bg-white dark:bg-[#111b21] px-3 py-2 shadow-lg shadow-[#0E1B3D]/10 text-[12.5px] whitespace-nowrap"
              style={{ left: `clamp(80px, ${((active + 0.5) / columns.length) * 100}%, calc(100% - 80px))`, top: 0 }}>
              {tip(active)}
            </div>
          )}
        </div>
        <ol className="mt-1.5 flex gap-[2px]" aria-hidden>
          {columns.map((column, i) => (
            // The latest label ends at the right edge (centred on a narrow column it would stick out past the chart)
            <li key={column.key} className={`flex flex-1 min-w-0 text-[11.5px] leading-tight text-[#6B7894] whitespace-nowrap ${i === last ? 'justify-end text-right' : 'justify-center text-center'}`}>
              {i === last || (last - i) % step === 0 ? <span>{axisLabel(i, step)}</span> : ''}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
