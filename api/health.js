import pg from 'pg'
let pool
export default async function health(request, response) {
  response.setHeader('Content-Type','application/json')
  response.setHeader('Cache-Control','no-store')
  if (request.method !== 'GET') {
    response.setHeader('Allow','GET')
    response.writeHead(405).end('{}')
    return
  }
  try {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) throw new Error('Not configured')
    pool ??= new pg.Pool({connectionString, max:2, connectionTimeoutMillis:3000, query_timeout:3000, idleTimeoutMillis:5000, allowExitOnIdle:true})
    if (!pool.listenerCount('error')) pool.on('error', () => console.warn('Database connection dropped'))
    await pool.query('SELECT 1')
    response.writeHead(200).end('{"ready":true}')
  } catch {
    response.writeHead(503).end('{"ready":false}')
  }
}
