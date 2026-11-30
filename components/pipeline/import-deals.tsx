'use client'

/**
 * List → Import: deals from an Excel or CSV file. The sheet is checked here first (same rules as the server), shown as
 * a preview with what is wrong row by row, then saved. Customers are matched by phone; the same deal twice is skipped.
 */

import { useState } from 'react'
import { AlertCircle, Check, Download, FileSpreadsheet, Info, Loader2 } from 'lucide-react'
import { checkDealImport, DEAL_COLUMNS, MAX_DEAL_ROWS, sampleDealsCsv, type DealImportCheck } from '@/lib/pipeline/import'
import { PRIORITY_LABEL } from '@/lib/pipeline/rules'
import { api, Modal, primaryButton, secondaryButton } from '../salon/ui'
import { money, selectInput, type PipelineData } from './shared'

type Flash = (tone: 'success' | 'error', text: string) => void

export function ImportDeals({ data, flash, onClose, onDone }: { data: PipelineData; flash: Flash; onClose: () => void; onDone: () => void }) {
  const { orgId, stages, team, currency, me } = data
  const ordered = [...stages].sort((a, b) => a.position - b.position)
  const [rows, setRows] = useState<unknown[][] | null>(null)
  const [check, setCheck] = useState<DealImportCheck | null>(null)
  const [fileName, setFileName] = useState('')
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [stageId, setStageId] = useState(ordered[0]?.id || '')
  const [owner, setOwner] = useState<'me' | 'none' | 'turn'>('me')

  async function pick(file: File | undefined) {
    if (!file) return
    setReading(true)
    setFileName(file.name)
    try {
      const XLSX = await import('xlsx')
      // raw: text files (CSV) keep their cells as typed, so 02/09/2026 stays 2 Sep (day first, Indian way) and is not
      // turned into 9 Feb by the reader's US date guess; Excel's own date cells still arrive as dates
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true })
      const sheet = book.Sheets[book.SheetNames[0]]
      const table = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' }).slice(0, MAX_DEAL_ROWS + 1)
      setRows(table)
      setCheck(checkDealImport(table, { stages: ordered, team }))
    } catch {
      flash('error', 'This file could not be read. Save it as Excel (.xlsx) or CSV and try again.')
      setRows(null); setCheck(null)
    } finally {
      setReading(false)
    }
  }

  function downloadSample() {
    const url = URL.createObjectURL(new Blob([sampleDealsCsv()], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'deals-sample.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function save() {
    if (!rows) return
    setSaving(true)
    try {
      const result = await api('/api/pipeline/import', { method: 'POST', body: JSON.stringify({ organizationId: orgId, rows, defaultStageId: stageId, owner, fileName }) })
      const parts = [`${result.added} deal${result.added === 1 ? '' : 's'} added${result.closed ? ` (${result.closed} already won or lost)` : ''}`]
      if (result.skipped) parts.push(`${result.skipped} already there`)
      if (result.errors?.length) parts.push(`${result.errors.length} row${result.errors.length === 1 ? '' : 's'} had problems`)
      flash(result.added ? 'success' : 'error', `${parts.join(', ')}.`)
      onDone()
      onClose()
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setSaving(false)
    }
  }

  const count = check?.deals.length ?? 0
  // Deals from before, with their dates: they fill the reports' past months
  const past = (check?.deals || []).filter((d) => d.createdAt || d.status !== 'active')
  const wonPast = past.filter((d) => d.status === 'won')
  const firstDay = past.map((d) => d.createdAt || d.closedAt).filter(Boolean).sort()[0] as string | undefined
  const stageOf = (id: string | null) => (id ? ordered.find((s) => s.id === id)?.name : ordered.find((s) => s.id === stageId)?.name) || '—'
  const dayOf = (at: string | null) => (at ? new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Kolkata' }) : '')
  const ownerOf = (id: string | undefined) => (id ? team.find((m) => m.id === id)?.full_name || 'Teammate' : owner === 'none' ? 'No owner' : owner === 'turn' ? 'In turn' : 'Me')

  return (
    <Modal title="Import deals" subtitle="From an Excel or CSV file" onClose={onClose} size="xl"
      footer={<>
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        <button type="button" onClick={save} disabled={!count || saving} className={primaryButton}>{saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}Add {count || ''} deal{count === 1 ? '' : 's'}</button>
      </>}>
      <div className="space-y-4 pb-1">
        <p className="text-[14.5px] text-[#4a5672] dark:text-slate-300">
          The first row has the headings. Each deal needs a <b className="text-[#0E1B3D] dark:text-white">Customer name</b> or a <b className="text-[#0E1B3D] dark:text-white">Phone</b>; the rest is optional: {DEAL_COLUMNS.filter((c) => c.key !== 'name' && c.key !== 'phone').map((c) => c.heading).join(', ')}. Customers already saved are found by their phone number, and a deal that is already there is not added again.
        </p>
        <p className="rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/30 px-3.5 py-3 text-[14px] text-[#006d5b] dark:text-emerald-300">
          <b>Old deals too:</b> put Won or Lost, <b>Came in on</b> and <b>Closed on</b>, and they count in the right month in Reports → Month by month.
        </p>
        <div className="flex flex-col min-[480px]:flex-row gap-2">
          <label className={`${primaryButton} cursor-pointer`}>
            {reading ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />} {fileName ? 'Choose another file' : 'Choose Excel or CSV file'}
            <input type="file" accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          <button type="button" onClick={downloadSample} className={secondaryButton}><Download size={16} /> Sample sheet</button>
        </div>
        {fileName && <p className="text-[13.5px] text-[#6B7894] break-all">{fileName}</p>}

        {check && (
          <>
            {check.errors.length > 0 && (
              <div role="alert" className="rounded-xl bg-[#fdf0f0] dark:bg-red-950/30 px-3.5 py-3 text-[13.5px] text-[#b91c1c] space-y-1 max-h-36 overflow-y-auto">
                <p className="font-bold">{check.errors.length} row{check.errors.length === 1 ? '' : 's'} left out:</p>
                {check.errors.slice(0, 40).map((e) => <p key={e} className="flex gap-1.5"><AlertCircle size={14} className="shrink-0 mt-0.5" /> {e}</p>)}
              </div>
            )}
            {check.warnings.length > 0 && (
              <div className="rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 px-3.5 py-3 text-[13.5px] text-[#4a5672] dark:text-slate-300 space-y-1 max-h-32 overflow-y-auto">
                {check.warnings.slice(0, 40).map((w) => <p key={w} className="flex gap-1.5"><Info size={14} className="shrink-0 mt-0.5" /> {w}</p>)}
              </div>
            )}
            {check.ignored.length > 0 && <p className="text-[13px] text-[#6B7894]">Columns not used: {check.ignored.join(', ')}</p>}

            {count > 0 && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="block text-[13.5px] font-semibold text-[#0E1B3D] dark:text-white mb-1">Deals with no stage go to</span>
                    <select value={stageId} onChange={(e) => setStageId(e.target.value)} className={`${selectInput} h-11 w-full`}>
                      {ordered.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  {me.canAssign && (
                    <label className="block">
                      <span className="block text-[13.5px] font-semibold text-[#0E1B3D] dark:text-white mb-1">Deals with no owner go to</span>
                      <select value={owner} onChange={(e) => setOwner(e.target.value as any)} className={`${selectInput} h-11 w-full`}>
                        <option value="me">Me</option>
                        <option value="turn">The team, in turn (Team settings)</option>
                        <option value="none">No one for now</option>
                      </select>
                    </label>
                  )}
                </div>

                {/* Preview: cards on phones, a table on wider screens */}
                <div>
                  <p className="text-[13.5px] font-semibold text-[#0E1B3D] dark:text-white mb-1.5">{count} deal{count === 1 ? '' : 's'} ready{count > 50 ? ' (first 50 shown)' : ''}</p>
                  {past.length > 0 && (
                    <p className="text-[13.5px] text-[#4a5672] dark:text-slate-300 mb-2">
                      {past.length} from before{firstDay ? `, since ${new Date(firstDay).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}` : ''}: {wonPast.length} won ({money(wonPast.reduce((sum, d) => sum + (d.value || 0), 0), currency, true)}), {past.filter((d) => d.status === 'lost').length} lost.
                    </p>
                  )}
                  <ul className="sm:hidden space-y-2">
                    {check.deals.slice(0, 50).map((deal) => (
                      <li key={deal.line} className="rounded-xl border border-[#e3e8f2] dark:border-slate-700 px-3 py-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <p className="min-w-0 text-[14.5px] font-semibold text-[#0E1B3D] dark:text-white [overflow-wrap:anywhere]">{deal.title}</p>
                          <p className="text-[14px] font-semibold tabular-nums whitespace-nowrap">{deal.value == null ? '—' : money(deal.value, currency, true)}</p>
                        </div>
                        <p className="text-[13px] text-[#6B7894] [overflow-wrap:anywhere]">{[deal.contact.name || deal.contact.company, deal.contact.phone].filter(Boolean).join(' · ')}</p>
                        <p className="text-[12.5px] text-[#8a94a8]">{deal.status === 'active' ? stageOf(deal.stageId) : deal.status === 'won' ? 'Won' : 'Lost'}{dayOf(deal.closedAt || deal.createdAt) ? ` ${dayOf(deal.closedAt || deal.createdAt)}` : ''} · {PRIORITY_LABEL[deal.priority]} · {ownerOf(deal.ownerId)}</p>
                      </li>
                    ))}
                  </ul>
                  <div className="max-sm:hidden rounded-xl border border-[#e3e8f2] dark:border-slate-700 overflow-auto max-h-72">
                    <table className="w-full text-[13.5px]">
                      <thead className="bg-[#f4f6fa] dark:bg-slate-800 text-[#6B7894] text-left sticky top-0">
                        <tr>{['Deal', 'Customer', 'Phone', 'Value', 'Stage', 'Came in', 'Owner'].map((h) => <th key={h} className={`px-3 py-2 font-semibold whitespace-nowrap ${h === 'Value' ? 'text-right' : ''}`}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {check.deals.slice(0, 50).map((deal) => (
                          <tr key={deal.line} className="border-t border-[#eef1f6] dark:border-slate-800 align-top">
                            <td className="px-3 py-2 font-semibold text-[#0E1B3D] dark:text-white">{deal.title}</td>
                            <td className="px-3 py-2 text-[#4a5672] dark:text-slate-300">{[deal.contact.name, deal.contact.company].filter(Boolean).join(' · ') || '—'}</td>
                            <td className="px-3 py-2 text-[#4a5672] dark:text-slate-300 whitespace-nowrap">{deal.contact.phone || '—'}</td>
                            <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{deal.value == null ? '—' : money(deal.value, currency)}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{deal.status === 'active' ? stageOf(deal.stageId) : `${deal.status === 'won' ? 'Won' : 'Lost'}${dayOf(deal.closedAt) ? ` ${dayOf(deal.closedAt)}` : ''}`}</td>
                            <td className="px-3 py-2 whitespace-nowrap text-[#4a5672] dark:text-slate-300">{dayOf(deal.createdAt) || 'Today'}</td>
                            <td className="px-3 py-2 whitespace-nowrap text-[#4a5672] dark:text-slate-300">{ownerOf(deal.ownerId)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
