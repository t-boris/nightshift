// The controlled migration job. It connects with a role that may change the schema and gives the
// restricted role of the running service access to the data only.
//   MIGRATION_DATABASE_URL=… node scripts/migrate.mjs [runtime-role]
import pg from 'pg'
import { createPool, loadMigrations, migrate } from '../server/db.mjs'

const url = process.env.MIGRATION_DATABASE_URL
if (!url) {
  console.error('MIGRATION_DATABASE_URL is required')
  process.exit(1)
}
const role = process.argv[2]
const pool = createPool(url)
try {
  const migrations = await loadMigrations()
  await migrate(pool, migrations)
  if (role) {
    const name = pg.escapeIdentifier(role)
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${name};
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${name};
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${name};
      REVOKE INSERT, UPDATE, DELETE ON schema_migration FROM ${name}`)
  }
  console.log(`Schema is at revision ${migrations.at(-1).version}`)
} finally {
  await pool.end()
}
