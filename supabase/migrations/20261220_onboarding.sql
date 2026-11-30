-- The welcome for new sign-ups (owner, 30 Nov 2026): the setup call they asked for (or not), and who saw the tour.
-- Safe to run more than once.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS onboarding JSONB NOT NULL DEFAULT '{}'::jsonb;

NOTIFY pgrst, 'reload schema';
