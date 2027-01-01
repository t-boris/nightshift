// Read-only Deployment & Environment probe worker for the Mac executor (F110).
// Probes configured /api/version and /api/health endpoints with zero mutations or arbitrary shell commands,
// redacts bounded probe logs on demand, and reports strictly current-observation results.
import { OutputRedactor } from './output-redaction.mjs'

async function probeEndpoint (url, timeoutMs = 8000) {
  const started = performance.now()
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
    const durationMs = Math.round(performance.now() - started)
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    return { ok: true, status: res.status, durationMs, text: text.slice(0, 4000), json }
  } catch (err) {
    return { ok: false, status: 0, durationMs: Math.round(performance.now() - started), error: err.message || 'Unreachable' }
  }
}

/** Claim and execute at most one queued read-only environment observation. */
export async function processDeploymentObservation ({ call, log = () => {} }) {
  const claimed = await call('/api/executor/deployments/claim', { method: 'POST', body: {} })
  const obs = claimed?.observation
  if (!obs) return false

  const redactor = new OutputRedactor({ files: obs.secretFiles ?? [] })
  const logLines = []
  const appendLog = line => logLines.push(`[${new Date().toISOString()}] ${redactor.text(line)}`)

  const finish = async payload => {
    await call(`/api/executor/deployments/${obs.id}/finish`, {
      method: 'POST',
      body: { leaseId: obs.leaseId, ...payload }
    }).catch(err => log(`Deploy probe ${obs.id}: could not report result: ${err.message}`))
  }

  try {
    const versionUrl = `${obs.baseUrl}${obs.versionPath || '/api/version'}`
    const healthUrl = `${obs.baseUrl}${obs.healthPath || '/api/health'}`
    appendLog(`Probing environment "${obs.environmentName}" (${obs.baseUrl})`)

    const [verRes, healthRes] = await Promise.all([probeEndpoint(versionUrl), probeEndpoint(healthUrl)])
    const checkResults = []

    let observedSha = null
    let servedRevision = null
    if (!verRes.ok) {
      appendLog(`GET ${versionUrl} -> unreachable: ${verRes.error}`)
      checkResults.push({ id: 'version', status: 'unknown', detail: `Unreachable: ${verRes.error}` })
    } else if (verRes.status !== 200) {
      appendLog(`GET ${versionUrl} -> HTTP ${verRes.status} (${verRes.durationMs} ms)`)
      checkResults.push({ id: 'version', status: 'fail', detail: `HTTP ${verRes.status}` })
    } else {
      observedSha = typeof verRes.json?.commit === 'string' && verRes.json.commit.trim()
        ? verRes.json.commit.trim()
        : typeof verRes.json?.sha === 'string' && verRes.json.sha.trim()
          ? verRes.json.sha.trim() : null
      servedRevision = typeof verRes.json?.revision === 'string' ? verRes.json.revision.trim() : observedSha
      appendLog(`GET ${versionUrl} -> HTTP 200 (${verRes.durationMs} ms) commit=${observedSha || 'none'} revision=${servedRevision || 'none'}`)
      checkResults.push({
        id: 'version',
        status: observedSha ? 'ok' : 'unknown',
        detail: observedSha ? `Serving ${observedSha}` : 'Version response did not include a commit SHA'
      })
    }

    let healthReady = null
    if (!healthRes.ok) {
      appendLog(`GET ${healthUrl} -> unreachable: ${healthRes.error}`)
      checkResults.push({ id: 'health', status: 'unknown', detail: `Unreachable: ${healthRes.error}` })
    } else if (healthRes.status === 200 && healthRes.json?.ready === true) {
      healthReady = true
      appendLog(`GET ${healthUrl} -> HTTP 200 ready=true (${healthRes.durationMs} ms)`)
      checkResults.push({ id: 'health', status: 'ok', detail: `ready=true (${healthRes.durationMs} ms)` })
    } else {
      healthReady = false
      const cause = healthRes.json?.cause ? ` (${healthRes.json.cause})` : ''
      appendLog(`GET ${healthUrl} -> HTTP ${healthRes.status} ready=false${cause} (${healthRes.durationMs} ms)`)
      checkResults.push({ id: 'health', status: 'fail', detail: `HTTP ${healthRes.status} ready=false${cause}` })
    }

    await finish({
      status: 'succeeded',
      observedSha,
      servedRevision,
      healthReady,
      checkResults,
      logs: obs.includeLogs ? logLines.join('\n') : null
    })
    return true
  } catch (err) {
    appendLog(`Probe error: ${err.message}`)
    await finish({
      status: 'failed',
      reason: redactor.text(err.message || 'Environment probe failed'),
      checkResults: [],
      logs: obs.includeLogs ? logLines.join('\n') : null
    })
    return true
  }
}
