/**
 * Saving deals checked by lib/pipeline/import.ts. Customers are found by phone (or made); a row whose customer already
 * has a deal with the same name (open or closed) is skipped, so uploading the same sheet twice adds nothing twice. Deals are saved
 * in batches, and each owner gets one phone pop-up ("12 new deals for you"), not one per deal.
 */

import { sendPush } from '../push'
import { personForNewLead } from '../team-access'
import type { ImportedDeal } from './import'
import { withPipelineSchema } from './schema'
import { loadStages, resolveContact, type PipelineActor } from './store'
import { istDate } from '../salon/spoken'
import { niceDay } from './history'

export type OwnerChoice = 'me' | 'none' | 'turn'

const keyOf = (contactId: string, title: string, day?: string | null) => `${contactId}|${title.trim().toLowerCase()}${day ? `|${day}` : ''}`

/** Run `work` over the items, `size` at a time. */
async function inGroups<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work))
}

async function sameNameContact(db: any, organizationId: string, name: string, company: string | null): Promise<string | null> {
  const full = name.trim().toLowerCase()
  if (!full) return null
  const first = full.split(' ')[0].replace(/[%_]/g, '')
  const { data } = await db.from('contacts').select('id, first_name, last_name, company').eq('organization_id', organizationId).ilike('first_name', first).limit(50)
  const hit = (data || []).find((c: any) => `${c.first_name || ''} ${c.last_name || ''}`.trim().toLowerCase() === full && (!company || String(c.company || '').trim().toLowerCase() === company.trim().toLowerCase()))
  return hit?.id || null
}

export async function importDeals(actor: PipelineActor, deals: ImportedDeal[], options: { defaultStageId?: string | null; owner?: OwnerChoice; fileName?: string | null }) {
  const { db, organizationId } = actor
  const problems: string[] = []
  const stages = await loadStages(db, organizationId)
  const defaultStage = stages.find((s: any) => s.id === options.defaultStageId)?.id || stages[0]?.id || null

  // 1. Customers: one per phone number, one per name (rows with no phone)
  const contactFor = new Map<string, string>()
  const customerKey = (deal: ImportedDeal) => deal.contact.phone || `name:${deal.contact.name.toLowerCase()}|${(deal.contact.company || '').toLowerCase()}`
  const firstRow = new Map<string, ImportedDeal>()
  for (const deal of deals) if (!firstRow.has(customerKey(deal))) firstRow.set(customerKey(deal), deal)
  await inGroups([...firstRow.entries()], 5, async ([key, deal]) => {
    try {
      // No phone: a saved customer with exactly this name (and company, when given) is the same person
      if (!deal.contact.phone) {
        const same = await sameNameContact(db, organizationId, deal.contact.name, deal.contact.company)
        if (same) { contactFor.set(key, same); return }
      }
      const found = await resolveContact(actor, { contact: deal.contact })
      if ('id' in found) contactFor.set(key, found.id)
      else problems.push(`Row ${deal.line}: ${found.error}`)
    } catch (error: any) {
      problems.push(`Row ${deal.line}: the customer could not be saved (${error?.message || 'error'}).`)
    }
  })

  // 2. Deals already there are skipped: same customer and deal name (and, for a past deal with its date, the same day
  // it came in: a customer who buys the same thing every month has one deal a month)
  const ids = [...new Set(contactFor.values())]
  const existing = new Set<string>()
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await db.from('leads').select('id, contact_id, title, created_at').eq('organization_id', organizationId).in('contact_id', ids.slice(i, i + 150))
    for (const lead of data || []) {
      if (!lead.contact_id || !lead.title) continue
      existing.add(keyOf(lead.contact_id, lead.title))
      if (lead.created_at) existing.add(keyOf(lead.contact_id, lead.title, istDate(lead.created_at)))
    }
  }

  // 3. The rows to save, with their owner
  const now = new Date().toISOString()
  const rows: any[] = []
  // Each saved row's dates, for its history lines (same order as rows)
  const plan: { createdAt: string | null; closedAt: string | null; status: string; reason: string | null }[] = []
  let skipped = 0
  for (const deal of deals) {
    const contactId = contactFor.get(customerKey(deal))
    if (!contactId) continue
    const day = deal.createdAt ? istDate(deal.createdAt) : null
    const key = keyOf(contactId, deal.title, day)
    if (existing.has(key)) { skipped++; continue }
    existing.add(key)
    existing.add(keyOf(contactId, deal.title))
    let owner: string | null
    if (!actor.canAssign) owner = actor.userId
    else if (deal.ownerId) owner = deal.ownerId
    else if (options.owner === 'none') owner = null
    else if (options.owner === 'turn') owner = await personForNewLead(db, organizationId, contactId)
    else owner = actor.userId
    const closedAt = deal.status === 'active' ? null : deal.closedAt || deal.createdAt || now
    rows.push({
      organization_id: organizationId, contact_id: contactId, title: deal.title, value: deal.value,
      pipeline_stage_id: deal.stageId || defaultStage, priority: deal.priority, status: deal.status, source: deal.source || 'other',
      assigned_to: owner, expected_close_date: deal.expected_close_date, next_follow_up_at: deal.next_follow_up_at,
      product_service: deal.product_service, notes: deal.notes, created_by: actor.userId,
      last_activity_at: closedAt || now,
      ...(deal.createdAt ? { created_at: deal.createdAt } : {}),
      ...(deal.status === 'won' ? { won_at: closedAt } : deal.status === 'lost' ? { lost_at: closedAt, won_lost_reason: deal.reason || 'Not given' } : {}),
    })
    plan.push({ createdAt: deal.createdAt, closedAt, status: deal.status, reason: deal.reason })
  }

  // 4. Saved 100 at a time; each gets its history on its own dates (came in, then won / lost)
  const saved: { id: string; assigned_to: string | null; status: string }[] = []
  const lines: any[] = []
  const from = `imported from a spreadsheet${options.fileName ? ` (${String(options.fileName).slice(0, 80)})` : ''}`
  for (let i = 0; i < rows.length; i += 100) {
    const batch = rows.slice(i, i + 100)
    const { data, error } = await withPipelineSchema(() => db.from('leads').insert(batch).select('id, assigned_to, status'))
    if (error) { problems.push(`${batch.length} deals could not be saved: ${error.message}`); continue }
    ;(data || []).forEach((lead: any, j: number) => {
      saved.push(lead)
      const dates = plan[i + j]
      if (!dates) return
      const base = { organization_id: organizationId, lead_id: lead.id, user_id: actor.userId }
      lines.push({ ...base, activity_type: 'creation', content: dates.createdAt ? `Deal ${from}, came in on ${niceDay(istDate(dates.createdAt))}` : `Deal ${from}`, ...(dates.createdAt ? { created_at: dates.createdAt } : {}) })
      if (dates.closedAt && dates.status !== 'active') {
        lines.push({ ...base, activity_type: 'status_change', content: dates.status === 'won' ? 'Won' : `Lost: ${dates.reason || 'Not given'}`, created_at: dates.closedAt })
      }
    })
  }
  for (let i = 0; i < lines.length; i += 200) {
    const { error } = await db.from('lead_activities').insert(lines.slice(i, i + 200))
    if (error) console.warn('[Pipeline import] History not saved:', error.message)
  }

  // 5. One pop-up per owner, for open deals only (old won / lost deals are no new work)
  const perOwner = new Map<string, number>()
  for (const lead of saved) if (lead.status === 'active' && lead.assigned_to && lead.assigned_to !== actor.userId) perOwner.set(lead.assigned_to, (perOwner.get(lead.assigned_to) || 0) + 1)
  for (const [userId, count] of perOwner) {
    await sendPush(db, { organizationId, userIds: [userId] }, { kind: 'deal', title: count === 1 ? 'A new deal for you' : `${count} new deals for you`, body: 'Imported into the Sales Pipeline', open: 'deals', tag: `import:${now}` }).catch(() => 0)
  }

  return { added: saved.length, skipped, problems, closed: saved.filter((lead) => lead.status !== 'active').length }
}
