-- Errors the phone app ran into (crash reporting in our own hands). One row per problem per workspace: the same
-- error again raises count and last_seen_at. Safe to run more than once. The app runs it on its own when first needed.
CREATE TABLE IF NOT EXISTS app_errors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID,
  fingerprint TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'error',
  message TEXT NOT NULL,
  stack TEXT,
  screen TEXT,
  app_version TEXT,
  platform TEXT,
  count INTEGER NOT NULL DEFAULT 1,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_errors_last_seen ON app_errors (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_errors_fingerprint ON app_errors (fingerprint, organization_id);
ALTER TABLE app_errors ENABLE ROW LEVEL SECURITY;
-- No policies: only the server (service role) reads and writes it.

NOTIFY pgrst, 'reload schema';
