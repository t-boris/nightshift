// The Vercel entry point: the same service as the local one, as one function.
// Migrations are not run here: `scripts/migrate.mjs` applies them under its own connection.
import { createApp } from '../server/app.mjs'

if (!process.env.DATABASE_URL) console.warn('DATABASE_URL is not set: the service stays unready')

const app = await createApp({ databaseUrl: process.env.DATABASE_URL ?? 'postgres://127.0.0.1:1/unset' })

export default app.server
