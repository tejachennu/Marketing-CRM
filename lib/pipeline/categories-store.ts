/**
 * A deal's category and sub-category in the database (`categories.ts` has the rules): two text columns on `leads`, set up
 * by the app the first time a deal is put in a category (lock 724519053, migration 20261226_deal_categories.sql).
 */

import { createAutoSetup, isMissingSchemaError, runMigrationSql } from '../schema-setup'

/** supabase/migrations/20261226_deal_categories.sql word for word. */
export const DEAL_CATEGORIES_SQL = `-- Deal categories and sub-categories (owner, 3 Dec 2026): the list lives in organizations.pipeline_settings.categories,
-- each deal keeps the ids it was put in, for the reports.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS subcategory_id TEXT;
CREATE INDEX IF NOT EXISTS idx_leads_category ON leads(organization_id, category_id) WHERE category_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
`

export const DEAL_CATEGORIES_LOCK = 724519053

export const dealCategoriesSetup = createAutoSetup('Deal categories', (connectionString) => runMigrationSql(connectionString, DEAL_CATEGORIES_SQL, DEAL_CATEGORIES_LOCK))

export function isMissingCategorySchema(error: any): boolean {
  return isMissingSchemaError(error, /category_id|subcategory_id/)
}

/** Run a database step; if the category columns are missing, set them up and try again. */
export async function withCategorySchema(step: () => PromiseLike<any>, setup: { ensure: () => Promise<boolean> } = dealCategoriesSetup): Promise<any> {
  const first = await step()
  if (!isMissingCategorySchema(first.error)) return first
  if (!(await setup.ensure())) return { ...first, error: { message: 'Deal categories could not be saved yet. Please try again in a minute.' } }
  let result = await step()
  for (let attempt = 1; attempt < 4 && isMissingCategorySchema(result.error); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
    result = await step()
  }
  return result
}

/** The business's category list (from its pipeline settings). */
export async function loadDealCategories(db: any, organizationId: string): Promise<import('./categories').DealCategory[]> {
  const { cleanCategories } = await import('./categories')
  const { data } = await db.from('organizations').select('pipeline_settings').eq('id', organizationId).maybeSingle()
  return cleanCategories(data?.pipeline_settings?.categories)
}
