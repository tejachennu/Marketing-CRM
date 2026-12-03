-- Sales Pipeline forms (owner, 2 Dec 2026): forms a business builds once and sends from a deal, as a web link or a
-- WhatsApp form, with the customer's answers. Safe to run more than once. The app runs it on its own when first needed.
CREATE TABLE IF NOT EXISTS lead_forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  thanks TEXT NOT NULL DEFAULT '',
  stage_on_fill UUID,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  wa_flow_id TEXT,
  wa_hash TEXT,
  wa_status TEXT NOT NULL DEFAULT 'none',
  wa_error TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_forms_org ON lead_forms(organization_id, active, name);

CREATE TABLE IF NOT EXISTS lead_form_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  form_id UUID REFERENCES lead_forms(id) ON DELETE SET NULL,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  contact_id UUID,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'sent',
  channel TEXT NOT NULL DEFAULT 'link',
  form_name TEXT NOT NULL DEFAULT '',
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  wa_flow_id TEXT,
  sent_by UUID,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_at TIMESTAMPTZ,
  filled_at TIMESTAMPTZ,
  filled_via TEXT,
  answers JSONB
);
CREATE INDEX IF NOT EXISTS idx_lead_form_requests_lead ON lead_form_requests(lead_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_form_requests_org ON lead_form_requests(organization_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_form_requests_form ON lead_form_requests(form_id);

-- Only the server reads them (no policies: the public keys see nothing)
ALTER TABLE lead_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_form_requests ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
