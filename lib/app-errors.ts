/**
 * Crash reporting in our own hands (owner, 1 Dec 2026: "fix all issues"; the release check found no crash reporting).
 * The phone app catches its own errors (Flutter errors and uncaught ones) and sends them to `POST /api/mobile/errors`;
 * they are kept in `app_errors`, one row per problem per workspace (the same error again raises its count), and Super
 * Admin → App problems lists them. No outside service, nothing about the customer: the error text, where in the code,
 * the screen, the app version and the phone kind. Personal details that slip into an error (emails, phone numbers,
 * long digit runs) are blanked before saving.
 */

import { createHash } from 'crypto'
import { createAutoSetup, isMissingSchemaError, runMigrationSql } from './schema-setup'

/** supabase/migrations/20261222_app_errors.sql word for word. */
export const APP_ERRORS_SQL = `-- Errors the phone app ran into (crash reporting in our own hands). One row per problem per workspace: the same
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
`

export const APP_ERRORS_LOCK = 724519049

export const appErrorsSchemaSetup = createAutoSetup('App errors', (connectionString) => runMigrationSql(connectionString, APP_ERRORS_SQL, APP_ERRORS_LOCK))

/** Run a database step; if the table is missing, set it up and try again. */
export async function withAppErrorsSchema(step: () => PromiseLike<any>, setup: { ensure: () => Promise<boolean> } = appErrorsSchemaSetup): Promise<any> {
  const first = await step()
  if (!isMissingSchemaError(first.error, /app_errors/)) return first
  if (!(await setup.ensure())) return first
  let result = await step()
  for (let attempt = 1; attempt < 4 && isMissingSchemaError(result.error, /app_errors/); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
    result = await step()
  }
  return result
}

export const APP_ERROR_KINDS = ['flutter', 'uncaught', 'network'] as const
export type AppErrorKind = (typeof APP_ERROR_KINDS)[number]

export interface AppErrorReport {
  kind: AppErrorKind
  message: string
  stack: string | null
  screen: string | null
  appVersion: string | null
  platform: string | null
}

/** Emails, phone numbers and other long digit runs (an order number, a card) are blanked: errors are not for data. */
export function scrubPersonal(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\+?\d[\d\s-]{8,}\d/g, '[number]')
    .replace(/\b(eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g, '[token]')
}

function line(value: unknown, max: number): string | null {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return text ? scrubPersonal(text).slice(0, max) : null
}

/** What the phone sent, cleaned; null when there is nothing to keep. */
export function cleanAppError(body: any): AppErrorReport | null {
  const message = line(body?.message, 500)
  if (!message) return null
  const kind = APP_ERROR_KINDS.includes(body?.kind) ? body.kind : 'uncaught'
  // The stack keeps its lines (the first 40), each cleaned
  const stack = typeof body?.stack === 'string'
    ? scrubPersonal(body.stack.split('\n').map((l: string) => l.trimEnd()).filter(Boolean).slice(0, 40).join('\n')).slice(0, 6000) || null
    : null
  return {
    kind,
    message,
    stack,
    screen: line(body?.screen, 80),
    appVersion: line(body?.appVersion, 40),
    platform: line(body?.platform, 20),
  }
}

/**
 * The same problem has the same fingerprint: the message without numbers and ids, and the first lines of the
 * stack that are the app's own code (lib/...dart:line).
 */
export function errorFingerprint(report: Pick<AppErrorReport, 'message' | 'stack'>): string {
  const message = report.message.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '#').replace(/\d+/g, '#')
  const own = (report.stack || '').split('\n').map((l) => l.match(/(?:package:\w+\/|lib\/)[\w/]+\.dart:\d+/)?.[0]).filter(Boolean).slice(0, 3)
  return createHash('sha1').update(`${message}|${own.join('|')}`).digest('hex').slice(0, 32)
}

/** Save one report: a new row, or the same problem's count raised. Never throws (a report must not break anything). */
export async function saveAppError(db: any, who: { organizationId: string | null; userId: string | null }, report: AppErrorReport, now = new Date()): Promise<'new' | 'again' | 'failed'> {
  try {
    const fingerprint = errorFingerprint(report)
    const at = now.toISOString()
    let find = db.from('app_errors').select('id, count').eq('fingerprint', fingerprint)
    find = who.organizationId ? find.eq('organization_id', who.organizationId) : find.is('organization_id', null)
    const { data: found, error: findError } = await withAppErrorsSchema(() => find.limit(1))
    if (findError) return 'failed'
    const row = found?.[0]
    if (row) {
      await db.from('app_errors').update({
        count: (Number(row.count) || 0) + 1, last_seen_at: at, user_id: who.userId,
        app_version: report.appVersion, screen: report.screen, stack: report.stack,
      }).eq('id', row.id)
      return 'again'
    }
    const { error } = await db.from('app_errors').insert({
      organization_id: who.organizationId, user_id: who.userId, fingerprint, kind: report.kind, message: report.message,
      stack: report.stack, screen: report.screen, app_version: report.appVersion, platform: report.platform,
      count: 1, first_seen_at: at, last_seen_at: at,
    })
    return error ? 'failed' : 'new'
  } catch {
    return 'failed'
  }
}

/** The latest problems for Super Admin, with the workspace's name; newest first. */
export async function latestAppErrors(db: any, limit = 100) {
  const { data, error } = await withAppErrorsSchema(() =>
    db.from('app_errors').select('*').order('last_seen_at', { ascending: false }).limit(Math.min(Math.max(limit, 1), 300)))
  if (error) {
    if (isMissingSchemaError(error, /app_errors/)) return { errors: [], ready: false }
    throw new Error(error.message)
  }
  const rows = data || []
  const orgIds = [...new Set(rows.map((r: any) => r.organization_id).filter(Boolean))]
  const names = new Map<string, string>()
  if (orgIds.length) {
    const { data: orgs } = await db.from('organizations').select('id, name').in('id', orgIds)
    for (const o of orgs || []) names.set(o.id, o.name)
  }
  return {
    ready: true,
    errors: rows.map((r: any) => ({
      id: r.id, workspace: r.organization_id ? names.get(r.organization_id) || 'A workspace' : 'Before sign-in',
      organizationId: r.organization_id, kind: r.kind, message: r.message, stack: r.stack, screen: r.screen,
      appVersion: r.app_version, platform: r.platform, count: r.count, firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at,
    })),
  }
}
