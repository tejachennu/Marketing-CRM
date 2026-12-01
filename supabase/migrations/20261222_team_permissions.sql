-- What each agent may do in the connectors (owner, 30 Nov 2026). Keys: lib/team-permissions.ts.
-- The app adds this itself on first use (lock 724519049); kept here for the record.
ALTER TABLE users ADD COLUMN IF NOT EXISTS access JSONB NOT NULL DEFAULT '{}'::jsonb;
