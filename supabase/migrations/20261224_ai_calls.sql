-- AI phone calling (Super Admin): calling lists and one row per person called. Safe to run more than once.
-- The app runs it on its own when first needed.
CREATE TABLE IF NOT EXISTS ai_call_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'English',
  greeting TEXT,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES ai_call_runs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  attempt_id TEXT,
  interaction_id TEXT,
  duration_seconds INTEGER,
  failure_reason TEXT,
  transcript JSONB,
  variables JSONB,
  answers JSONB,
  summary TEXT,
  interested TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_calls_run ON ai_calls(run_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_calls_attempt ON ai_calls(attempt_id) WHERE attempt_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_calls_person ON ai_calls(run_id, phone);

-- Server only: no one reads these with the public key
ALTER TABLE ai_call_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_calls ENABLE ROW LEVEL SECURITY;
NOTIFY pgrst, 'reload schema';
