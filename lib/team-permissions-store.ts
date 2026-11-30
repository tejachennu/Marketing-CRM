/**
 * Saving each agent's connector switches (`users.access`, rules in lib/team-permissions.ts). The column adds itself the
 * first time a switch is saved (lock 724519048, migration 20261221_team_permissions.sql); until then every agent has the
 * defaults, because the user row is read with `*`.
 */
import { createAutoSetup, isMissingSchemaError, runMigrationSql } from './schema-setup'
import { TEAM_PERMISSIONS_LOCK, TEAM_PERMISSIONS_SQL } from './team-permissions'

export const teamPermissionsSchemaSetup = createAutoSetup('Team permissions', (connectionString) => runMigrationSql(connectionString, TEAM_PERMISSIONS_SQL, TEAM_PERMISSIONS_LOCK))

const MISSING = /\baccess\b/

/** Run a step that needs `users.access`; on a missing column it is added and the step runs again. */
export async function withTeamPermissionsSchema<T extends { error?: any }>(step: () => PromiseLike<T>, setup: { ensure: () => Promise<boolean> } = teamPermissionsSchemaSetup): Promise<T> {
  let result = await step()
  if (!isMissingSchemaError(result?.error, MISSING)) return result
  if (!(await setup.ensure())) return result
  result = await step()
  for (let attempt = 1; attempt < 4 && isMissingSchemaError(result?.error, MISSING); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
    result = await step()
  }
  return result
}
