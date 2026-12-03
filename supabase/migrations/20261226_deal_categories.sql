-- Deal categories and sub-categories (owner, 3 Dec 2026): the list lives in organizations.pipeline_settings.categories,
-- each deal keeps the ids it was put in, for the reports.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS subcategory_id TEXT;
CREATE INDEX IF NOT EXISTS idx_leads_category ON leads(organization_id, category_id) WHERE category_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
