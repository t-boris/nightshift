// Print a new one-time owner setup secret. Access to the database is the local authority.
import { createPool } from '../server/db.mjs'
import { createSetupSecret } from '../server/auth.mjs'

const pool = createPool(process.env.DATABASE_URL)
try {
  console.log(await createSetupSecret(pool))
} finally {
  await pool.end()
}
