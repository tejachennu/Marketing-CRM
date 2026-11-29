-- Sales Pipeline settings (owner, 29 Nov 2026): "New chats become deals" and the stage they start in.
-- Safe to run more than once.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pipeline_settings JSONB NOT NULL DEFAULT '{}'::jsonb;

NOTIFY pgrst, 'reload schema';
