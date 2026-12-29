// Entry point of the local web and API service.
import { createApp } from '../server/app.mjs'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error('DATABASE_URL is required')
  process.exit(1)
}

const app = await createApp({
  databaseUrl,
  leaseSeconds: Number(process.env.NIGHTSHIFT_LEASE_SECONDS) || 60
})
// Inside the container the service listens on all interfaces; Compose publishes it on loopback only.
const port = await app.listen(Number(process.env.PORT) || 3000, process.env.HOST || '127.0.0.1')
console.log(`NightShift service is listening on port ${port}`)

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => app.close().finally(() => process.exit(0)))
}
