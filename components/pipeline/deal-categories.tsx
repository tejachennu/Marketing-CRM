'use client'

/**
 * Deal categories and sub-categories (owner, 3 Dec 2026: "every deal ki category and sub categories ... settings nunchi
 * setup cheskovali ... analytics"). The editor for Sales Pipeline → Stages, the picker for a deal, and a hook that loads
 * the list once for the other screens. Rules in lib/pipeline/categories.ts.
 */

import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Plus, Tags, Trash2, X } from 'lucide-react'
import { api, card, input, primaryButton, secondaryButton } from '../salon/ui'
import { selectInput } from './shared'
import { MAX_CATEGORIES, MAX_NAME, MAX_SUBS, type DealCategory } from '@/lib/pipeline/categories'

/** The business's category list (empty while it loads or when none are set up). */
export function useDealCategories(orgId: string): [DealCategory[], (list: DealCategory[]) => void] {
  const [list, setList] = useState<DealCategory[]>([])
  useEffect(() => {
    if (!orgId) return
    api(`/api/pipeline/settings?organizationId=${orgId}`).then((result) => setList(result.settings?.categories || [])).catch(() => {})
  }, [orgId])
  return [list, setList]
}

/** Category, then its sub-category: two selects side by side (stacked on phones). */
export function CategoryPicker({ categories, categoryId, subcategoryId, onChange, disabled }: {
  categories: DealCategory[]
  categoryId: string | null
  subcategoryId: string | null
  onChange: (categoryId: string | null, subcategoryId: string | null) => void
  disabled?: boolean
}) {
  const current = categories.find((c) => c.id === categoryId)
  return (
    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
      <label className="block">
        <span className="block text-[13px] font-semibold text-[#0E1B3D] dark:text-white mb-1">Category</span>
        <select value={categoryId || ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null, null)} className={`${selectInput} h-11`}>
          <option value="">No category</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          {categoryId && !current && <option value={categoryId}>Removed category</option>}
        </select>
      </label>
      <label className="block">
        <span className="block text-[13px] font-semibold text-[#0E1B3D] dark:text-white mb-1">Sub-category</span>
        <select value={subcategoryId || ''} disabled={disabled || !current || !current.subs.length} onChange={(e) => onChange(categoryId, e.target.value || null)} className={`${selectInput} h-11`}>
          <option value="">{!current ? 'Pick a category first' : current.subs.length ? 'None' : 'No sub-categories'}</option>
          {(current?.subs || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
    </div>
  )
}

/** Settings card: add, rename, remove categories and the sub-categories under each, then Save. */
export function DealCategoriesCard({ orgId, canEdit, flash }: { orgId: string; canEdit: boolean; flash: (tone: 'success' | 'error', text: string) => void }) {
  const [saved, setSaved] = useState<DealCategory[] | null>(null)
  const [draft, setDraft] = useState<DealCategory[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newSub, setNewSub] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api(`/api/pipeline/settings?organizationId=${orgId}`)
      .then((result) => { const list = result.settings?.categories || []; setSaved(list); setDraft(list) })
      .catch(() => { setSaved([]); setDraft([]) })
  }, [orgId])

  const changed = saved && JSON.stringify(draft) !== JSON.stringify(saved)
  // New ones get a temporary id here; the server gives the real one when saving
  const tempId = (p: string) => `tmp:${p}${Math.random().toString(36).slice(2, 8)}`
  const taken = (name: string, list: { name: string }[]) => list.some((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase())

  const addCategory = () => {
    const name = newName.trim()
    if (!name || taken(name, draft) || draft.length >= MAX_CATEGORIES) return
    const id = tempId('c')
    setDraft([...draft, { id, name, subs: [] }])
    setNewName('')
    setOpen(id)
  }
  const addSub = (cat: DealCategory) => {
    const name = newSub.trim()
    if (!name || taken(name, cat.subs) || cat.subs.length >= MAX_SUBS) return
    setDraft(draft.map((c) => (c.id === cat.id ? { ...c, subs: [...c.subs, { id: tempId('s'), name }] } : c)))
    setNewSub('')
  }
  const rename = (id: string, name: string) => setDraft(draft.map((c) => (c.id === id ? { ...c, name } : c)))
  const renameSub = (catId: string, subId: string, name: string) => setDraft(draft.map((c) => (c.id === catId ? { ...c, subs: c.subs.map((s) => (s.id === subId ? { ...s, name } : s)) } : c)))

  const save = async () => {
    if (draft.some((c) => !c.name.trim() || c.subs.some((s) => !s.name.trim()))) {
      flash('error', 'Every category and sub-category needs a name.')
      return
    }
    setBusy(true)
    try {
      // Temporary ids go without an id, so the server makes real ones
      const body = draft.map((c) => ({ ...(c.id.startsWith('tmp:') ? {} : { id: c.id }), name: c.name, subs: c.subs.map((s) => ({ ...(s.id.startsWith('tmp:') ? {} : { id: s.id }), name: s.name })) }))
      const result = await api('/api/pipeline/settings', { method: 'PUT', body: JSON.stringify({ organizationId: orgId, categories: body }) })
      const list = result.settings?.categories || []
      setSaved(list); setDraft(list); setOpen(null)
      flash('success', 'Deal categories saved.')
    } catch (err: any) {
      flash('error', err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`${card} p-4 @xl:p-5`}>
      <div className="flex items-start gap-3">
        <span className="h-10 w-10 shrink-0 rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] flex items-center justify-center"><Tags size={19} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[18px] font-extrabold text-[#0E1B3D] dark:text-white">Deal categories</h2>
          <p className="text-[14px] text-[#4a5672] dark:text-slate-400">Sort your deals, like <span className="font-semibold">Bridal → Makeup, Hair</span> or <span className="font-semibold">Corporate → Events</span>. Each deal gets a category and a sub-category, and Reports shows sales by them.</p>
        </div>
      </div>
      {!saved ? (
        <div className="py-8 flex justify-center"><Loader2 className="animate-spin text-[#008069]" size={24} /></div>
      ) : (
        <>
          {draft.length === 0 && <p className="mt-4 rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 p-3 text-[14px] text-[#4a5672] dark:text-slate-400">No categories yet.{canEdit ? ' Add your first one below.' : ''}</p>}
          <ul className="mt-4 space-y-2">
            {draft.map((cat) => {
              const isOpen = open === cat.id
              return (
                <li key={cat.id} className="rounded-xl border border-[#e3e8f2] dark:border-slate-700">
                  <div className="flex items-center gap-2 p-2">
                    <button type="button" onClick={() => { setOpen(isOpen ? null : cat.id); setNewSub('') }} aria-label={isOpen ? `Close ${cat.name}` : `Open ${cat.name}`} aria-expanded={isOpen}
                      className="h-10 w-9 shrink-0 rounded-lg flex items-center justify-center text-[#4a5672] hover:bg-[#f4f6fa] dark:hover:bg-slate-800 cursor-pointer">{isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</button>
                    {canEdit ? (
                      <input value={cat.name} maxLength={MAX_NAME} aria-label="Category name" onChange={(e) => rename(cat.id, e.target.value)} className={`${input} flex-1 min-w-0`} />
                    ) : <span className="flex-1 min-w-0 text-[15px] font-semibold text-[#0E1B3D] dark:text-white truncate">{cat.name}</span>}
                    <span className="hidden min-[420px]:inline shrink-0 text-[12.5px] text-[#6B7894]">{cat.subs.length} sub</span>
                    {canEdit && (
                      <button type="button" onClick={() => setDraft(draft.filter((c) => c.id !== cat.id))} aria-label={`Remove ${cat.name}`}
                        className="h-10 w-9 shrink-0 rounded-lg flex items-center justify-center text-[#6B7894] hover:text-[#b91c1c] hover:bg-[#fdf0f0] dark:hover:bg-red-950/30 cursor-pointer"><Trash2 size={16} /></button>
                    )}
                  </div>
                  {isOpen && (
                    <div className="border-t border-[#eef1f6] dark:border-slate-800 p-2 pl-4 @xl:pl-12 space-y-2">
                      {cat.subs.length === 0 && <p className="text-[13.5px] text-[#6B7894]">No sub-categories. Deals in {cat.name || 'this category'} can still be saved.</p>}
                      {cat.subs.map((sub) => (
                        <div key={sub.id} className="flex items-center gap-2">
                          {canEdit ? (
                            <input value={sub.name} maxLength={MAX_NAME} aria-label="Sub-category name" onChange={(e) => renameSub(cat.id, sub.id, e.target.value)} className={`${input} flex-1 min-w-0`} />
                          ) : <span className="flex-1 text-[14.5px] text-[#0E1B3D] dark:text-white">{sub.name}</span>}
                          {canEdit && (
                            <button type="button" onClick={() => setDraft(draft.map((c) => (c.id === cat.id ? { ...c, subs: c.subs.filter((s) => s.id !== sub.id) } : c)))} aria-label={`Remove ${sub.name}`}
                              className="h-10 w-9 shrink-0 rounded-lg flex items-center justify-center text-[#6B7894] hover:text-[#b91c1c] hover:bg-[#fdf0f0] dark:hover:bg-red-950/30 cursor-pointer"><X size={16} /></button>
                          )}
                        </div>
                      ))}
                      {canEdit && (
                        <div className="flex flex-col @xl:flex-row gap-2">
                          <input value={newSub} onChange={(e) => setNewSub(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addSub(cat) }} maxLength={MAX_NAME} placeholder="New sub-category, like Makeup" aria-label="New sub-category name" className={`${input} flex-1 min-w-0`} />
                          <button type="button" onClick={() => addSub(cat)} disabled={!newSub.trim() || taken(newSub, cat.subs) || cat.subs.length >= MAX_SUBS} className={secondaryButton}><Plus size={16} /> Add sub-category</button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {canEdit && (
            <div className="mt-3 flex flex-col @xl:flex-row gap-2">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addCategory() }} maxLength={MAX_NAME} placeholder="New category, like Bridal" aria-label="New category name" className={`${input} flex-1 min-w-0`} />
              <button type="button" onClick={addCategory} disabled={!newName.trim() || taken(newName, draft) || draft.length >= MAX_CATEGORIES} className={secondaryButton}><Plus size={16} /> Add category</button>
            </div>
          )}
          {canEdit && changed && (
            <div className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-4 border-t border-[#eef1f6] dark:border-slate-800">
              <button type="button" onClick={() => setDraft(saved)} className={secondaryButton}>Undo changes</button>
              <button type="button" onClick={save} disabled={busy} className={primaryButton}>{busy && <Loader2 size={16} className="animate-spin" />}Save categories</button>
            </div>
          )}
          {!canEdit && <p className="mt-3 text-[13px] text-[#6B7894]">Only people allowed to set up the pipeline can change these.</p>}
          {canEdit && <p className="mt-3 text-[12.5px] text-[#8a94a8]">Renaming keeps the deals in it. Removing a category leaves its deals as &ldquo;Removed category&rdquo; in Reports until you give them another one.</p>}
        </>
      )}
    </section>
  )
}
