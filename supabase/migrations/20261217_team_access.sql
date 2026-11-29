-- Team access (owner, 29 Nov 2026): chats and leads apart for each person, and new chats / leads shared out in turn.
-- Empty see_all_chats / see_all_leads = the older single see_all switch. Safe to run more than once.
ALTER TABLE users ADD COLUMN IF NOT EXISTS see_all_chats BOOLEAN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS see_all_leads BOOLEAN;

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS auto_assign JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS auto_assign_chat_turn BIGINT NOT NULL DEFAULT 0;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS auto_assign_lead_turn BIGINT NOT NULL DEFAULT 0;

NOTIFY pgrst, 'reload schema';
