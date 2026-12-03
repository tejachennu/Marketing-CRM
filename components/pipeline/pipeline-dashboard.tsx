'use client'

/**
 * Sales Pipeline → Dashboard (owner, 2 Dec 2026: "admin dashboard so he can see all the data analytics, team
 * performance too"): for admins and managers who see every deal. The range's sales, sales day by day, the forms sent
 * from deals, and every teammate's numbers in one place.
 */

import { useEffect, useMemo, useState } from 'react'
import { AlarmClock, ClipboardList, Loader2, MessageCircle, Percent, Table2, Trophy, Users, Wallet } from 'lucide-react'
import type { DashboardPerson, FormsReport, TrendPoint } from '@/lib/pipeline/dashboard'
import type { DateRange } from '@/lib/salon/ranges'
import { DateRangeFilter } from '../salon/date-range'
import { api, Avatar, card, StatTile } from '../salon/ui'
import { ColumnChart } from './column-chart'
import { money, pickedChip, plainChip, type PipelineData } from './shared'

interface Dashboard {
  report: {
    open: { count: number; value: number }
    created: number
    won: { count: number; value: number }
    lost: number
    winRate: number | null
    averageDeal: number | null
    averageDaysToClose: number | null
    followUps: { overdue: number; today: number }
    byStage: { id: string; name: string; count: number; value: number }[]
  }
  trend: { by: 'day' | 'week'; points: TrendPoint[] }
  forms: Omit<FormsReport, 'byPerson'>
  people: DashboardPerson[]
  chats: { open: number; unread: number; noOwner: number }
  truncated: boolean
}

const th = 'px-3 py-2.5 text-[12.5px] font-bold uppercase tracking-wide text-[#6B7894] whitespace-nowrap'
const td = 'px-3 py-2.5 text-[14px] text-[#0E1B3D] dark:text-slate-200 whitespace-nowrap tabular-nums'
const chip = (on: boolean) => `h-8 px-3 rounded-full border text-[13px] font-semibold cursor-pointer whitespace-nowrap ${on ? pickedChip : `${plainChip} bg-white dark:bg-transparent`}`

export function PipelineDashboard({ data, range, onRangeChange }: { data: PipelineData; range: DateRange; onRangeChange: (range: DateRange) => void }) {
  const { orgId, currency } = data
  const [dash, setDash] = useState<Dashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    setLoading(true)
    const query = new URLSearchParams({ organizationId: orgId, preset: range.preset, from: range.from, to: range.to })
    api(`/api/pipeline/dashboard?${query}`)
      .then((result) => { if (live) { setDash(result); setError('') } })
      .catch((err) => { if (live) setError(err.message || 'The dashboard could not be loaded.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [orgId, range.preset, range.from, range.to])

  if (error && !dash) return <div className={`${card} p-5 text-[15px] text-[#b91c1c]`}>{error}</div>
  if (!dash) return <div className={`${card} p-8 flex justify-center`}><Loader2 className="animate-spin text-[#008069]" /></div>

  const { report, forms, people, chats } = dash
  const overdue = report.followUps.overdue
  const lateTotal = people.reduce((sum, p) => sum + p.overdue, 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-col @xl:flex-row @xl:items-center gap-2 @xl:justify-between">
        <DateRangeFilter value={range} onChange={onRangeChange} loading={loading} />
        {dash.truncated && <p className="text-[12.5px] text-[#6B7894]">Counting the newest 20,000 deals.</p>}
      </div>

      <div className="grid grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-6 gap-2 @xl:gap-3">
        <StatTile label="Won" value={money(report.won.value, currency, true)} icon={<Trophy size={18} />} tone="green" hint={`${report.won.count} deal${report.won.count === 1 ? '' : 's'}`} />
        <StatTile label="Win rate" value={report.winRate === null ? '–' : `${report.winRate}%`} icon={<Percent size={18} />} hint={`${report.won.count} won · ${report.lost} lost`} />
        <StatTile label="New deals" value={report.created} icon={<Users size={18} />} hint={report.averageDeal ? `avg won ${money(report.averageDeal, currency, true)}` : 'in this range'} />
        <StatTile label="Open now" value={money(report.open.value, currency, true)} icon={<Wallet size={18} />} hint={`${report.open.count} deal${report.open.count === 1 ? '' : 's'}`} />
        <StatTile label="Forms filled" value={forms.sent ? `${forms.filled} of ${forms.sent}` : '0'} icon={<ClipboardList size={18} />} hint={forms.fillRate === null ? 'none sent yet' : `${forms.fillRate}% filled · ${forms.waiting} waiting`} />
        {/* Like the other tiles, red only when something is late */}
        <div className={`${card} p-3.5 @xl:px-5 @xl:py-4 flex flex-col items-start @xl:flex-row @xl:items-center gap-2 @xl:gap-3 ${overdue ? 'border-[#f3c7c7] dark:border-red-900' : ''}`}>
          <span className={`h-8 w-8 @xl:h-11 @xl:w-11 shrink-0 rounded-lg @xl:rounded-xl flex items-center justify-center ${overdue ? 'bg-[#fdf0f0] text-[#b91c1c] dark:bg-red-950/30' : 'bg-[#f4f6fa] text-[#0E1B3D] dark:bg-slate-800 dark:text-slate-100'}`}><AlarmClock size={18} /></span>
          <div className="min-w-0 w-full">
            <div className="text-[12.5px] @xl:text-[13px] font-semibold text-[#6B7894] dark:text-slate-400 truncate">Follow-ups late</div>
            <div className={`text-[20px] @xl:text-[22px] font-extrabold tracking-tight leading-tight ${overdue ? 'text-[#b91c1c]' : 'text-[#0E1B3D] dark:text-white'}`}>{overdue}</div>
            <div className="text-[12px] text-[#8a94a8] truncate">{report.followUps.today} due today</div>
          </div>
        </div>
      </div>

      <SalesChart trend={dash.trend} currency={currency} />

      <TeamTable people={people} currency={currency} lateTotal={lateTotal} />

      <div className="grid grid-cols-1 gap-4 @4xl:grid-cols-2">
        <FormsCard forms={forms} />
        <section className={`${card} p-4 @xl:p-5 space-y-4`}>
          <div>
            <h3 className="text-[16px] font-extrabold text-[#0E1B3D] dark:text-white">Open deals by stage</h3>
            <p className="text-[13px] text-[#6B7894]">{report.averageDaysToClose === null ? 'Where every open deal stands now' : `Won deals took ${report.averageDaysToClose} days on average`}</p>
          </div>
          <ul className="space-y-3">
            {report.byStage.map((stage) => {
              const top = Math.max(1, ...report.byStage.map((s) => s.count))
              return (
                <li key={stage.id}>
                  <div className="flex items-baseline justify-between gap-3 text-[14px]">
                    <span className="font-semibold text-[#0E1B3D] dark:text-white truncate">{stage.name}</span>
                    <span className="shrink-0 text-[#4a5672] dark:text-slate-300 tabular-nums"><span className="font-bold text-[#0E1B3D] dark:text-white">{stage.count}</span> · {money(stage.value, currency, true)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[#eef1f6] dark:bg-slate-800 overflow-hidden">
                    <div className="h-full rounded-full bg-[#008069]" style={{ width: `${stage.count ? Math.max(3, Math.round((stage.count / top) * 100)) : 0}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="flex items-start gap-2 rounded-xl bg-[#f6f8fc] dark:bg-slate-900 px-3.5 py-3 text-[14px] text-[#4a5672] dark:text-slate-300">
            <MessageCircle size={17} className="shrink-0 mt-0.5 text-[#008069]" />
            <span>{chats.open} open chat{chats.open === 1 ? '' : 's'}, {chats.unread} waiting for a reply{chats.noOwner ? <>, <span className="font-semibold text-[#b91c1c]">{chats.noOwner} with no one</span></> : ''}.</span>
          </div>
        </section>
      </div>
    </div>
  )
}

// ── Sales over time ─────────────────────────────────────────────────────────

function SalesChart({ trend, currency }: { trend: Dashboard['trend']; currency: string }) {
  const [metric, setMetric] = useState<'won' | 'created'>('won')
  const [table, setTable] = useState(false)
  const points = trend.points
  const totals = useMemo(() => points.reduce((s, p) => ({ won: s.won + p.won, value: s.value + p.wonValue, created: s.created + p.created }), { won: 0, value: 0, created: 0 }), [points])
  const unit = trend.by === 'week' ? 'Week' : 'Day'
  const quiet = !totals.won && !totals.created

  return (
    <section className={`${card} p-4 @xl:p-5`}>
      <div className="flex flex-col @3xl:flex-row @3xl:items-start @3xl:justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[16px] font-extrabold text-[#0E1B3D] dark:text-white">{metric === 'won' ? 'Sales won' : 'Deals that came in'}, {trend.by === 'week' ? 'week by week' : 'day by day'}</h3>
          <p className="text-[13px] text-[#6B7894]">{money(totals.value, currency, true)} won from {totals.won} deal{totals.won === 1 ? '' : 's'} · {totals.created} came in</p>
        </div>
        {!quiet && (
          <div className="flex flex-wrap items-center gap-1.5">
            <div role="radiogroup" aria-label="What to show" className="flex gap-1.5">
              <button type="button" role="radio" aria-checked={metric === 'won'} onClick={() => setMetric('won')} className={chip(metric === 'won')}>Won</button>
              <button type="button" role="radio" aria-checked={metric === 'created'} onClick={() => setMetric('created')} className={chip(metric === 'created')}>Deals in</button>
            </div>
            <button type="button" onClick={() => setTable((v) => !v)} aria-pressed={table} className={`${chip(table)} inline-flex items-center gap-1.5`}><Table2 size={14} /> {table ? 'Chart' : 'Table'}</button>
          </div>
        )}
      </div>

      {quiet ? (
        <p className="mt-4 rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 px-3.5 py-3 text-[14px] text-[#4a5672] dark:text-slate-300">No deals came in or were won in these dates. Pick a longer range above.</p>
      ) : table ? (
        <div className="mt-4 overflow-x-auto max-h-[320px] overflow-y-auto">
          <table className="w-full text-left text-[14px]">
            <thead className="sticky top-0 bg-white dark:bg-[#111b21]">
              <tr className="border-b border-[#eef1f6] dark:border-slate-800 text-[12.5px] font-semibold text-[#6B7894]"><th className="py-2 pr-3">{unit}</th><th className="py-2 px-3 text-right">Came in</th><th className="py-2 px-3 text-right">Won</th><th className="py-2 pl-3 text-right">Won value</th></tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.key} className="border-b last:border-0 border-[#eef1f6] dark:border-slate-800 text-[#0E1B3D] dark:text-slate-200 tabular-nums">
                  <td className="py-2 pr-3 font-semibold whitespace-nowrap">{p.label}</td><td className="py-2 px-3 text-right">{p.created}</td><td className="py-2 px-3 text-right">{p.won}</td><td className="py-2 pl-3 text-right font-bold whitespace-nowrap">{money(p.wonValue, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-4">
          <ColumnChart
            labelWidth={56}
            columns={points.map((p) => ({ key: p.key, value: metric === 'won' ? p.wonValue : p.created, aria: `${p.label}: ${money(p.wonValue, currency)} won from ${p.won} deal${p.won === 1 ? '' : 's'}, ${p.created} came in` }))}
            format={(value) => (metric === 'won' ? money(value, currency, true) : String(value))}
            tip={(i) => {
              const p = points[i]
              return (
                <>
                  <p className="text-[#6B7894] font-semibold">{p.label}</p>
                  <p className="text-[15px] font-extrabold text-[#0E1B3D] dark:text-white tabular-nums">{metric === 'won' ? money(p.wonValue, currency) : `${p.created} came in`}</p>
                  <p className="text-[#4a5672] dark:text-slate-300 tabular-nums">{p.won} won{metric === 'won' ? ` · ${p.created} came in` : ` · ${money(p.wonValue, currency, true)}`}</p>
                </>
              )
            }}
            axisLabel={(i) => points[i].label.replace('Week of ', '')}
          />
        </div>
      )}
    </section>
  )
}

// ── Team ────────────────────────────────────────────────────────────────────

/** A thin bar under a win rate, so the team can be compared at a glance */
function RateBar({ rate }: { rate: number | null }) {
  if (rate === null) return <span className="text-[#8a94a8]">–</span>
  return (
    <span className="inline-flex flex-col items-end gap-1 w-[64px]">
      <span>{rate}%</span>
      <span className="block h-1.5 w-full rounded-full bg-[#eef1f6] dark:bg-slate-800 overflow-hidden"><span className="block h-full rounded-full bg-[#008069]" style={{ width: `${Math.max(rate ? 4 : 0, rate)}%` }} /></span>
    </span>
  )
}

function TeamTable({ people, currency, lateTotal }: { people: DashboardPerson[]; currency: string; lateTotal: number }) {
  // The person who won the most in these dates (only when someone won something)
  const best = people.find((p) => p.id && p.wonValue > 0)?.id || null
  const topTag = <span className="ml-1.5 inline-flex items-center gap-1 h-5 px-1.5 rounded-full bg-[#e7f5f0] dark:bg-emerald-950/40 text-[11px] font-bold text-[#006d5b] dark:text-emerald-300 align-middle"><Trophy size={11} /> Top</span>
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="px-4 @xl:px-5 pt-4 @xl:pt-5 pb-3">
        <h3 className="text-[16px] font-extrabold text-[#0E1B3D] dark:text-white">Team performance</h3>
        <p className="text-[13px] text-[#6B7894]">Won and lost in these dates; open deals, late follow-ups and chats as they are now{lateTotal ? '' : ' · nobody is late'}</p>
      </div>
      {!people.length ? (
        <p className="px-5 pb-5 text-[14px] text-[#4a5672]">No teammates yet.</p>
      ) : (
        <>
          {/* Phones: one card per person */}
          <ul className="@3xl:hidden divide-y divide-[#eef1f6] dark:divide-slate-800 border-t border-[#eef1f6] dark:border-slate-800">
            {people.map((p) => (
              <li key={p.id || 'none'} className="px-4 py-3 flex gap-3">
                <Avatar name={p.name} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-[15px] font-bold text-[#0E1B3D] dark:text-white truncate">{p.name}{p.id === best && topTag}</span>
                    <span className="shrink-0 text-[15px] font-extrabold text-[#0E1B3D] dark:text-white tabular-nums">{money(p.wonValue, currency, true)}</span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-[#4a5672] dark:text-slate-300 tabular-nums">
                    {p.won} won · {p.lost} lost{p.winRate !== null ? ` · ${p.winRate}% win rate` : ''}
                  </p>
                  <p className="text-[13px] text-[#6B7894] tabular-nums">
                    {p.open} open ({money(p.openValue, currency, true)}) · {p.overdue ? <span className="font-semibold text-[#b91c1c]">{p.overdue} late</span> : 'none late'}
                    {p.formsSent ? ` · forms ${p.formsFilled} of ${p.formsSent} filled` : ''} · {p.chats} chat{p.chats === 1 ? '' : 's'}{p.unreadChats ? ` (${p.unreadChats} waiting)` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <div className="@max-3xl:hidden overflow-x-auto border-t border-[#eef1f6] dark:border-slate-800">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[#eef1f6] dark:border-slate-800">
                  <th className={th}>Person</th><th className={`${th} text-right`}>Won</th><th className={`${th} text-right`}>Won value</th><th className={`${th} text-right`}>Lost</th><th className={`${th} text-right`}>Win rate</th>
                  <th className={`${th} text-right`}>Open</th><th className={`${th} text-right`}>Late</th><th className={`${th} text-right`}>Forms filled</th><th className={`${th} text-right`}>Chats</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.id || 'none'} className="border-b last:border-0 border-[#eef1f6] dark:border-slate-800">
                    <td className={`${td} font-semibold`}>
                      <span className="flex items-center gap-2.5 max-w-[260px]"><Avatar name={p.name} size={30} /><span className="truncate">{p.name}</span>{p.id === best && topTag}</span>
                    </td>
                    <td className={`${td} text-right`}>{p.won}</td>
                    <td className={`${td} text-right font-bold`}>{money(p.wonValue, currency, true)}</td>
                    <td className={`${td} text-right`}>{p.lost}</td>
                    <td className={`${td} text-right`}><RateBar rate={p.winRate} /></td>
                    <td className={`${td} text-right`}>{p.open} <span className="text-[#6B7894]">· {money(p.openValue, currency, true)}</span></td>
                    <td className={`${td} text-right ${p.overdue ? 'text-[#b91c1c] font-bold' : ''}`}>{p.overdue}</td>
                    <td className={`${td} text-right`}>{p.formsSent ? `${p.formsFilled} of ${p.formsSent}` : '–'}</td>
                    <td className={`${td} text-right`}>{p.chats}{p.unreadChats ? <span className="text-[#6B7894]"> · {p.unreadChats} waiting</span> : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

// ── Forms ───────────────────────────────────────────────────────────────────

function FormsCard({ forms }: { forms: Dashboard['forms'] }) {
  const steps = [
    { label: 'Sent', value: forms.sent },
    { label: 'Opened', value: forms.opened },
    { label: 'Filled', value: forms.filled },
  ]
  const top = Math.max(1, forms.sent)
  return (
    <section className={`${card} p-4 @xl:p-5 space-y-4`}>
      <div>
        <h3 className="text-[16px] font-extrabold text-[#0E1B3D] dark:text-white">Forms</h3>
        <p className="text-[13px] text-[#6B7894]">{forms.sent ? `Sent in this range${forms.hoursToFill !== null ? ` · usually filled in ${forms.hoursToFill < 1 ? 'under an hour' : `${forms.hoursToFill} h`}` : ''}` : 'No forms sent in this range. Send one from any deal.'}</p>
      </div>
      <ul className="space-y-3">
        {steps.map((step) => (
          <li key={step.label}>
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
              <span className="font-semibold text-[#0E1B3D] dark:text-white">{step.label}</span>
              <span className="shrink-0 text-[#4a5672] dark:text-slate-300 tabular-nums"><span className="font-bold text-[#0E1B3D] dark:text-white">{step.value}</span>{forms.sent ? ` · ${Math.round((step.value / top) * 100)}%` : ''}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-[#eef1f6] dark:bg-slate-800 overflow-hidden">
              <div className="h-full rounded-full bg-[#008069]" style={{ width: `${step.value ? Math.max(3, Math.round((step.value / top) * 100)) : 0}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {!!forms.byForm.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead><tr className="border-b border-[#eef1f6] dark:border-slate-800"><th className={`${th} pl-0`}>Form</th><th className={`${th} text-right`}>Sent</th><th className={`${th} text-right`}>Filled</th><th className={`${th} text-right pr-0`}>Rate</th></tr></thead>
            <tbody>
              {forms.byForm.map((f) => (
                <tr key={f.id || f.name} className="border-b last:border-0 border-[#eef1f6] dark:border-slate-800">
                  <td className={`${td} pl-0 font-semibold !whitespace-normal break-words`}>{f.name}</td><td className={`${td} text-right`}>{f.sent}</td><td className={`${td} text-right`}>{f.filled}</td><td className={`${td} text-right pr-0`}>{f.fillRate === null ? '–' : `${f.fillRate}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {forms.waiting > 0 && <p className="text-[13.5px] text-[#4a5672] dark:text-slate-300">{forms.waiting} form{forms.waiting === 1 ? '' : 's'} still waiting to be filled (any day).</p>}
    </section>
  )
}
