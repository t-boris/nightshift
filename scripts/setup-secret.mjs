// Print a new one-time setup secret for the first account, or reset a forgotten password with
// `node scripts/setup-secret.mjs reset-password <email>`. Access to the database is the authority for both.
import { createPool } from '../server/db.mjs'
import { createSetupSecret, hasAccount, resetPassword } from '../server/accounts.mjs'

const pool = createPool(process.env.DATABASE_URL)
try {
  const [command, email] = process.argv.slice(2)
  if (command === 'reset-password') {
    console.log(await resetPassword(pool, email))
  } else if (await hasAccount(pool)) {
    console.error('An account already exists. Sign in, ask for an invitation or use reset-password <email>')
    process.exitCode = 1
  } else {
    console.log(await createSetupSecret(pool))
  }
} finally {
  await pool.end()
}
