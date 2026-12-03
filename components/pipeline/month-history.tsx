'use client'

/**
 * Reports → Month by month: what was won (or how many deals came in) each month, back to the first deal, so past deals
 * brought in with their real dates show where they belong. One series at a time (one axis), columns with a hover /
 * focus readout, the highest and the latest month labelled, and the same numbers as a table.
 */

import { useMemo, useState } from 'react'
import { Table2 } from 'lucide-react'
import type { MonthRow } from '@/lib/pipeline/history'
import { card } from '../salon/ui'
import { money, pickedChip, plainChip } from './shared'
import { ColumnChart } from './column-chart'

type Metric = 'won' | 'created'
type Span = 12 | 24 | 0

export function MonthHistory({ rows, currency }: { rows: MonthRow[]; currency: string }) {
  const [metric, setMetric] = useState<Metric>('won')
  const [span, setSpan] = useState<Span>(12)
  const [table, setTable] = useState(false)

  const shown = useMemo(() => (span ? rows.slice(-span) : rows), [rows, span])
  const valueOf = (row: MonthRow) => (metric === 'won' ? row.wonValue : row.created)
  const fmt = (value: number) => (metric === 'won' ? money(value, currency, true) : String(value))
  const hasAny = rows.some((row) => row.created || row.won || row.lost)

  const last = shown.length - 1
  const totals = shown.reduce((sum, row) => ({ won: sum.won + row.won, value: sum.value + row.wonValue, lost: sum.lost + row.lost, created: sum.created + row.created }), { won: 0, value: 0, lost: 0, created: 0 })
  const chip = (on: boolean) => `h-8 px-3 rounded-full border text-[13px] font-semibold cursor-pointer whitespace-nowrap ${on ? pickedChip : `${plainChip} bg-white dark:bg-transparent`}`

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
        <div className="mt-4">
          <ColumnChart
            columns={shown.map((row) => ({ key: row.month, value: valueOf(row), aria: `${row.label}: ${money(row.wonValue, currency)} won from ${row.won} deal${row.won === 1 ? '' : 's'}, ${row.created} came in, ${row.lost} lost` }))}
            format={fmt}
            tip={(i) => {
              const row = shown[i]
              return (
                <>
                  <p className="text-[#6B7894] font-semibold">{row.label}</p>
                  <p className="text-[15px] font-extrabold text-[#0E1B3D] dark:text-white tabular-nums">{metric === 'won' ? money(row.wonValue, currency) : `${row.created} came in`}</p>
                  <p className="text-[#4a5672] dark:text-slate-300 tabular-nums">{row.won} won · {row.lost} lost{metric === 'won' ? ` · ${row.created} came in` : ` · ${money(row.wonValue, currency, true)} won`}{row.winRate != null ? ` · ${row.winRate}% win rate` : ''}</p>
                </>
              )
            }}
            axisLabel={(i, step) => {
              // The year under January, and under the first month that has a label
              const [name, year] = shown[i].label.split(' ')
              return <>{name}{(name === 'Jan' || i === last % step) && <span className="block text-[10.5px] text-[#8a94a8]">{year}</span>}</>
            }}
          />
        </div>
      )}
    </section>
  )
}
