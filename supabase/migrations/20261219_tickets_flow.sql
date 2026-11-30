-- Tickets (owner, 30 Nov 2026: "improve the tickets flow"): who solved a ticket and what they did.
-- Safe to run more than once.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS summary TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS channel TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS ai_paused BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS first_reply_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved_by UUID;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolution_note TEXT;

-- The old AI assistant wrote "active" and "closed"; every screen lists "open" and "resolved"
UPDATE tickets SET status = 'open' WHERE status = 'active';
UPDATE tickets SET status = 'resolved' WHERE status = 'closed';

CREATE INDEX IF NOT EXISTS idx_tickets_conversation_status ON tickets(conversation_id, status);
CREATE INDEX IF NOT EXISTS idx_tickets_org_status_created ON tickets(organization_id, status, created_at DESC);

NOTIFY pgrst, 'reload schema';
