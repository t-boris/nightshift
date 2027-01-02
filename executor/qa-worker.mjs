// Dedicated End-to-End QA executor worker (F111) — runs strictly outside the coding-agent runner (0 model tokens).
// Executes API and opt-in isolated web checks with strict allowlist enforcement on every request and redirect hop,
// header/secret redaction, per-step timings, HTTP reports, and deterministic PNG screenshots.
import { capturePage } from './browser-capture.mjs'
import { OutputRedactor } from './output-redaction.mjs'

const SENSITIVE_HEADER = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token)$/i
const MAX_REDIRECTS = 5

function redactHeaders (headersObj) {
  const out = {}
  for (const [k, v] of Object.entries(headersObj ?? {})) {
    out[k] = SENSITIVE_HEADER.test(k) ? '[REDACTED]' : String(v).slice(0, 300)
  }
  return out
}

function originAllowed (urlStr, allowlist) {
  try {
    const parsed = new URL(urlStr)
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    return allowlist.includes(parsed.origin)
  } catch {
    return false
  }
}

/** Fetch a URL while enforcing `allowlist` on the initial request AND every manual redirect hop. */
async function guardedFetch (urlStr, { method = 'GET', headers = {}, body = null, allowlist, timeoutMs = 10000 }) {
  let current = urlStr
  const hops = []
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!originAllowed(current, allowlist)) {
      const targetOrigin = (() => { try { return new URL(current).origin } catch { return current } })()
      throw Object.assign(new Error(`Blocked off-allowlist request or redirect to ${targetOrigin}`), { blockedOrigin: targetOrigin })
    }
    const reqHeaders = new Headers()
    for (const [k, v] of Object.entries(headers ?? {})) reqHeaders.set(k, String(v))
    const init = {
      method: hop === 0 ? method : 'GET',
      headers: reqHeaders,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    }
    if (hop === 0 && body !== null && body !== undefined && !['GET', 'HEAD'].includes(method)) {
      if (typeof body === 'string') init.body = body
      else {
        if (!reqHeaders.has('content-type')) reqHeaders.set('content-type', 'application/json')
        init.body = JSON.stringify(body)
      }
    }
    const res = await fetch(current, init)
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      const nextUrl = new URL(res.headers.get('location'), current).href
      hops.push({ from: current, status: res.status, to: nextUrl })
      if (!originAllowed(nextUrl, allowlist)) {
        const blockedOrigin = new URL(nextUrl).origin
        throw Object.assign(new Error(`Blocked off-allowlist redirect to ${blockedOrigin}`), { blockedOrigin })
      }
      current = nextUrl
      continue
    }
    const text = await res.text()
    const resHeaders = {}
    for (const [k, v] of res.headers.entries()) resHeaders[k] = v
    return { finalUrl: current, status: res.status, headers: resHeaders, text, hops }
  }
  throw new Error(`Exceeded maximum redirect limit (${MAX_REDIRECTS})`)
}

function resolveJsonPath (obj, path) {
  let cur = obj
  for (const part of String(path).split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = cur[part]
  }
  return cur
}

function stripTags (html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Claim and execute at most one queued End-to-End QA run for this executor. */
export async function processQARun ({ call, log = () => {} }) {
  const claimed = await call('/api/executor/qa/claim', { method: 'POST', body: {} })
  const run = claimed?.run
  if (!run) return false

  const redactor = new OutputRedactor({ files: run.secretFiles ?? [] })
  const allowlist = Array.isArray(run.allowlistOrigins) && run.allowlistOrigins.length
    ? run.allowlistOrigins
    : [new URL(run.targetUrl).origin]

  const finish = async (status, payload = {}) => {
    await call(`/api/executor/qa/${run.id}/finish`, {
      method: 'POST',
      body: { leaseId: run.leaseId, generation: run.generation, status, ...payload }
    }).catch(err => log(`QA ${run.id}: could not report result: ${err.message}`))
  }

  try {
    const scenario = run.scenario ?? {}
    if (scenario.kind === 'web' && !run.browserEnabled) {
      await finish('blocked', {
        reason: 'Isolated test browser is disabled by default for this scenario. Enable it explicitly before running web checks.',
        stepResults: []
      })
      return true
    }

    // Best-effort revision probe on the allowlisted target origin when expectedSha or versionPath is set.
    let observedSha = null
    const versionPath = scenario.versionPath || '/api/version'
    try {
      const verUrl = new URL(versionPath, run.targetUrl).href
      if (originAllowed(verUrl, allowlist)) {
        const probe = await guardedFetch(verUrl, { method: 'GET', allowlist, timeoutMs: 4000 })
        if (probe.status === 200) {
          const parsed = JSON.parse(probe.text)
          const cand = parsed?.commit || parsed?.revision || null
          if (typeof cand === 'string' && cand.trim()) observedSha = cand.trim()
        }
      }
    } catch {}

    const steps = Array.isArray(scenario.steps) ? scenario.steps : []
    const stepResults = []
    let allPassed = true
    let failureReason = null

    for (const step of steps) {
      const started = performance.now()
      const stepUrl = step.path && /^https?:\/\//i.test(step.path)
        ? step.path
        : new URL(step.path || '/', run.targetUrl).href
      try {
        const isApi = scenario.kind === 'api' || step.kind === 'api'
        let res
        let consoleErrors = []
        let screenshotPngBase64 = null
        let failures = []
        if (!isApi && run.browserEnabled) {
          const captured = await capturePage({
            targetUrl: stepUrl,
            allowlistOrigins: allowlist,
            viewportWidth: step.viewportWidth || 1280,
            viewportHeight: step.viewportHeight || 800,
            selector: step.selector || null,
            timeoutMs: 12000,
            redact: text => redactor.text(text)
          })
          res = {
            finalUrl: captured.finalUrl,
            status: captured.statusCode,
            headers: captured.headers,
            text: captured.htmlSnippet,
            hops: []
          }
          consoleErrors = captured.consoleErrors
          if (step.expectStatus != null && res.status !== Number(step.expectStatus)) {
            failures.push(`Expected HTTP ${step.expectStatus}, got ${res.status}`)
          }
          if (step.expectText && !captured.visibleText.includes(step.expectText) && !captured.htmlSnippet.includes(step.expectText)) {
            failures.push(`Rendered page did not contain expected text "${step.expectText}"`)
          }
          if (step.selector && !captured.selectorFound) {
            failures.push(`Selector "${step.selector}" not found in rendered page`)
          }
          if (step.captureScreenshot) screenshotPngBase64 = captured.pngBase64
        } else {
          res = await guardedFetch(stepUrl, {
            method: isApi ? (step.method || 'GET') : 'GET',
            headers: step.headers ?? {},
            body: isApi ? step.body : null,
            allowlist
          })
          if (step.expectStatus != null && res.status !== Number(step.expectStatus)) {
            failures.push(`Expected HTTP ${step.expectStatus}, got ${res.status}`)
          }
          const visibleText = isApi ? res.text : stripTags(res.text)
          if (step.expectText && !res.text.includes(step.expectText) && !visibleText.includes(step.expectText)) {
            failures.push(`Response did not contain expected text "${step.expectText}"`)
          }
          if (step.expectJsonPath) {
            let parsed
            try { parsed = JSON.parse(res.text) } catch { failures.push('Response was not valid JSON') }
            if (parsed !== undefined) {
              const actual = resolveJsonPath(parsed, step.expectJsonPath)
              if (step.expectEquals !== undefined) {
                if (JSON.stringify(actual) !== JSON.stringify(step.expectEquals)) {
                  failures.push(`JSON path "${step.expectJsonPath}" was ${JSON.stringify(actual)}, expected ${JSON.stringify(step.expectEquals)}`)
                }
              } else if (actual === undefined) {
                failures.push(`JSON path "${step.expectJsonPath}" was missing`)
              }
            }
          }
          if (!isApi && res.status >= 400) consoleErrors.push(`HTTP ${res.status} loading ${res.finalUrl}`)
        }
        const durationMs = Math.round(performance.now() - started)
        const passed = failures.length === 0
        if (!passed) { allPassed = false; failureReason ??= `${step.title}: ${failures.join('; ')}` }

        stepResults.push({
          id: step.id,
          title: step.title,
          kind: step.kind,
          status: passed ? 'passed' : 'failed',
          durationMs,
          detail: passed ? `OK (${res.status} in ${durationMs} ms)` : failures.join('; '),
          httpReport: {
            method: isApi ? (step.method || 'GET') : 'GET',
            url: res.finalUrl,
            status: res.status,
            durationMs,
            redirects: res.hops,
            requestHeaders: redactHeaders(step.headers),
            responseHeaders: redactHeaders(res.headers),
            bodySnippet: redactor.text(res.text.slice(0, 2000))
          },
          screenshotPngBase64,
          consoleErrors
        })
      } catch (err) {
        const durationMs = Math.round(performance.now() - started)
        allPassed = false
        const msg = redactor.text(err.message || 'Step execution failed')
        failureReason ??= `${step.title}: ${msg}`
        stepResults.push({
          id: step.id,
          title: step.title,
          kind: step.kind,
          status: 'failed',
          durationMs,
          detail: msg,
          httpReport: { method: step.method || 'GET', url: stepUrl, status: 0, durationMs, error: msg },
          screenshotPngBase64: null,
          consoleErrors: [msg]
        })
      }
    }

    await finish(allPassed ? 'passed' : 'failed', {
      observedSha,
      reason: failureReason,
      stepResults
    })
    return true
  } catch (err) {
    await finish('failed', { reason: redactor.text(err.message || 'QA run failed'), stepResults: [] })
    return true
  }
}
