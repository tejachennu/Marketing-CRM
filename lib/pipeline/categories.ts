/**
 * Deal categories and sub-categories (owner, 3 Dec 2026: "every deal ki category and sub categories vundali, evi
 * settings nunchi setup cheskovali, so manchi analytics ki chala easy ga vuntadi, and every deal ki description").
 *
 * The business sets its own list in Sales Pipeline → Stages → "Deal categories" (kept in
 * `organizations.pipeline_settings.categories`); each deal keeps the ids it was put in (`leads.category_id`,
 * `leads.subcategory_id`, set up by `categories-store.ts`). Ids never change when a name is edited, so the reports keep
 * counting a renamed category as the same one. Browser-safe: no imports.
 */

export interface DealSubCategory {
  id: string
  name: string
}

export interface DealCategory {
  id: string
  name: string
  subs: DealSubCategory[]
}

export const MAX_CATEGORIES = 30
export const MAX_SUBS = 30
export const MAX_NAME = 40

const ID = /^[a-z0-9_-]{2,40}$/i
const clean = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)

/** A new id that is not taken yet ("c_k3x9"). */
export function newCategoryId(prefix: 'c' | 's', taken: Set<string>, random: () => number = Math.random): string {
  for (let i = 0; i < 50; i++) {
    const id = `${prefix}_${Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0')}`
    if (!taken.has(id)) return id
  }
  return `${prefix}_${Date.now().toString(36)}`
}

/**
 * The list as the business sent it, cleaned: names 1–40 letters, no two with the same name (ignoring case), at most 30
 * categories of at most 30 sub-categories, ids kept when they are good and made when they are new or repeated.
 */
export function cleanCategories(raw: unknown, random: () => number = Math.random): DealCategory[] {
  const list = Array.isArray(raw) ? raw : []
  const taken = new Set<string>()
  const names = new Set<string>()
  const out: DealCategory[] = []
  for (const item of list) {
    if (out.length >= MAX_CATEGORIES) break
    const name = clean(item?.name)
    if (!name || names.has(name.toLowerCase())) continue
    names.add(name.toLowerCase())
    let id = typeof item?.id === 'string' && ID.test(item.id) && !taken.has(item.id) ? item.id : ''
    if (!id) id = newCategoryId('c', taken, random)
    taken.add(id)
    const subNames = new Set<string>()
    const subs: DealSubCategory[] = []
    for (const sub of Array.isArray(item?.subs) ? item.subs : []) {
      if (subs.length >= MAX_SUBS) break
      const subName = clean(typeof sub === 'string' ? sub : sub?.name)
      if (!subName || subNames.has(subName.toLowerCase())) continue
      subNames.add(subName.toLowerCase())
      let subId = typeof sub?.id === 'string' && ID.test(sub.id) && !taken.has(sub.id) ? sub.id : ''
      if (!subId) subId = newCategoryId('s', taken, random)
      taken.add(subId)
      subs.push({ id: subId, name: subName })
    }
    out.push({ id, name, subs })
  }
  return out
}

/**
 * Check a deal's category and sub-category against the list. Empty = no category. A sub-category needs its category,
 * and must be one of that category's. Returns the ids to save, or a refusal in plain words.
 */
export function checkDealCategory(categories: DealCategory[], categoryId: unknown, subId: unknown): { categoryId: string | null; subcategoryId: string | null } | { error: string; field: string } {
  const cat = typeof categoryId === 'string' && categoryId ? categoryId : null
  const sub = typeof subId === 'string' && subId ? subId : null
  if (!cat) {
    if (sub) return { error: 'Choose the category first, then the sub-category.', field: 'category_id' }
    return { categoryId: null, subcategoryId: null }
  }
  const found = categories.find((c) => c.id === cat)
  if (!found) return { error: 'That category is not in your list. Pick one from Settings → Deal categories.', field: 'category_id' }
  if (sub && !found.subs.some((s) => s.id === sub)) return { error: `That sub-category is not under ${found.name}.`, field: 'subcategory_id' }
  return { categoryId: cat, subcategoryId: sub }
}

/** "Bridal · Makeup", "Bridal", or "" (a category that was removed shows as "Removed category"). */
export function categoryLabel(categories: DealCategory[], categoryId: string | null | undefined, subId?: string | null): string {
  if (!categoryId) return ''
  const cat = categories.find((c) => c.id === categoryId)
  if (!cat) return 'Removed category'
  const sub = subId ? cat.subs.find((s) => s.id === subId) : null
  return sub ? `${cat.name} · ${sub.name}` : cat.name
}

interface CategoryDeal {
  status?: string | null
  value?: number | string | null
  category_id?: string | null
  subcategory_id?: string | null
  created_at?: string | null
  won_at?: string | null
  lost_at?: string | null
}

export interface CategoryCount {
  id: string | null
  name: string
  /** Deals that came in during the range */
  created: number
  /** Open deals now, and their value */
  open: number
  openValue: number
  /** Won and lost during the range */
  won: number
  wonValue: number
  lost: number
  winRate: number | null
}

export interface CategoryReportRow extends CategoryCount {
  subs: CategoryCount[]
}

const within = (iso: string | null | undefined, range?: { start: string; end: string }) => {
  if (!range) return true
  if (!iso) return false
  return iso >= range.start && iso < range.end
}

/**
 * The numbers per category, and per sub-category inside it: deals that came in, open now (with value), won (with
 * value) and lost in the range, win rate. Deals with no category are "No category"; a removed one "Removed category".
 * Sorted by won value, then open value.
 */
export function categoryReport(deals: CategoryDeal[], categories: DealCategory[], range?: { start: string; end: string }): CategoryReportRow[] {
  const blank = (id: string | null, name: string): CategoryCount => ({ id, name, created: 0, open: 0, openValue: 0, won: 0, wonValue: 0, lost: 0, winRate: null })
  const rows = new Map<string, CategoryReportRow>()
  const rowFor = (catId: string | null | undefined): CategoryReportRow => {
    const known = catId ? categories.find((c) => c.id === catId) : null
    const key = known ? known.id : catId ? '__removed' : '__none'
    let row = rows.get(key)
    if (!row) {
      row = { ...blank(known ? known.id : null, known ? known.name : catId ? 'Removed category' : 'No category'), subs: [] }
      rows.set(key, row)
    }
    return row
  }
  const subFor = (row: CategoryReportRow, catId: string | null | undefined, subId: string | null | undefined): CategoryCount | null => {
    const cat = catId ? categories.find((c) => c.id === catId) : null
    if (!cat) return null
    const known = subId ? cat.subs.find((s) => s.id === subId) : null
    const id = known ? known.id : null
    let sub = row.subs.find((s) => s.id === id)
    if (!sub) {
      sub = blank(id, known ? known.name : 'No sub-category')
      row.subs.push(sub)
    }
    return sub
  }
  const add = (deal: CategoryDeal, apply: (count: CategoryCount) => void) => {
    const row = rowFor(deal.category_id)
    apply(row)
    const sub = subFor(row, deal.category_id, deal.subcategory_id)
    if (sub) apply(sub)
  }
  for (const deal of deals) {
    const value = Number(deal.value) || 0
    if (within(deal.created_at, range)) add(deal, (c) => { c.created++ })
    if (deal.status === 'active') add(deal, (c) => { c.open++; c.openValue += value })
    if (deal.status === 'won' && within(deal.won_at, range)) add(deal, (c) => { c.won++; c.wonValue += value })
    if (deal.status === 'lost' && within(deal.lost_at, range)) add(deal, (c) => { c.lost++ })
  }
  const finish = (c: CategoryCount) => {
    c.openValue = Math.round(c.openValue * 100) / 100
    c.wonValue = Math.round(c.wonValue * 100) / 100
    c.winRate = c.won + c.lost ? Math.round((c.won / (c.won + c.lost)) * 100) : null
  }
  const order = (a: CategoryCount, b: CategoryCount) => b.wonValue - a.wonValue || b.openValue - a.openValue || b.created - a.created || a.name.localeCompare(b.name)
  const out = [...rows.values()].filter((r) => r.created || r.open || r.won || r.lost)
  for (const row of out) {
    finish(row)
    row.subs = row.subs.filter((s) => s.created || s.open || s.won || s.lost)
    row.subs.forEach(finish)
    row.subs.sort(order)
  }
  // "No category" and "Removed category" go last
  return out.sort((a, b) => (a.id ? 0 : 1) - (b.id ? 0 : 1) || order(a, b))
}
