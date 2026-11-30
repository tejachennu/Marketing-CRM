-- Sales Pipeline extras (owner, 30 Nov 2026): products on a deal, quotes the customer accepts from a link, and tasks.
-- Safe to run more than once. The app runs it on its own when these are first needed.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS prices_include_gst BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS lead_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 1,
  price NUMERIC(14,2) NOT NULL DEFAULT 0,
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  product_id UUID,
  source TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_items_lead ON lead_items(lead_id, position);

CREATE TABLE IF NOT EXISTS lead_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  number TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'sent',
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  valid_until DATE,
  note TEXT,
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  viewed_at TIMESTAMPTZ,
  answered_at TIMESTAMPTZ,
  answer_note TEXT,
  UNIQUE (organization_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_lead_quotes_lead ON lead_quotes(lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lead_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'todo',
  due_at TIMESTAMPTZ,
  assigned_to UUID,
  created_by UUID,
  done_at TIMESTAMPTZ,
  done_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_tasks_open ON lead_tasks(organization_id, assigned_to, due_at) WHERE done_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_lead_tasks_lead ON lead_tasks(lead_id);

-- Only the server reads them (no policies: the public keys see nothing)
ALTER TABLE lead_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_tasks ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
