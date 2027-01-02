// Zero-dependency headless Chromium CDP browser capture for UI Preview and opt-in Web QA (F111, BUG-027).
// Uses Node 22 built-in fetch + WebSocket against a locally installed Chromium/Chrome/Edge/Brave binary
// with a throw-away temporary profile, browser sandbox preserved, local-only CDP port (127.0.0.1),
// strict CDP Fetch.enable origin allowlist on every request & redirect, real console/exception capture,
// and real full-viewport PNG screenshots. Fails closed if no browser binary is installed.
import { spawn } from 'node:child_process'
import { accessSync, constants, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decodePNG } from '../shared/visual-diff.mjs'

const BROWSER_CANDIDATES = process.platform === 'darwin'
  ? [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary'
    ]
  : process.platform === 'win32'
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
      ]
    : [
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/snap/bin/chromium'
      ]

function isExecutable (filePath) {
  try {
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Locate an installed local Chromium-family browser binary, or return null if unavailable. */
export function findBrowserBinary () {
  if (Object.hasOwn(process.env, 'NIGHTSHIFT_BROWSER_BIN')) {
    const raw = String(process.env.NIGHTSHIFT_BROWSER_BIN ?? '').trim()
    if (!raw || /^(none|disabled|false|0)$/i.test(raw)) return null
    return isExecutable(raw) ? raw : null
  }
  for (const candidate of BROWSER_CANDIDATES) {
    if (isExecutable(candidate)) return candidate
  }
  return null
}

export function originAllowed (urlStr, allowlist) {
  try {
    const parsed = new URL(urlStr)
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    if (parsed.username || parsed.password) return false
    return Array.isArray(allowlist) && allowlist.includes(parsed.origin)
  } catch {
    return false
  }
}

async function freeLocalPort () {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(err => err ? reject(err) : resolve(port))
    })
  })
}

function formatConsoleArgs (args) {
  return (args ?? []).map(a => {
    if (a.value !== undefined) return String(a.value)
    if (a.description) return String(a.description)
    return a.type || ''
  }).filter(Boolean).join(' ').trim()
}

/**
 * Render `targetUrl` in an isolated headless Chromium instance (sandbox preserved) and capture a real PNG screenshot.
 * Enforces `allowlistOrigins` on the initial request, every redirect hop, and every subresource request via CDP Fetch.
 */
export async function capturePage ({
  targetUrl,
  allowlistOrigins,
  viewportWidth = 1440,
  viewportHeight = 900,
  selector = null,
  timeoutMs = 12000,
  redact = s => String(s ?? '')
}) {
  const allowlist = Array.isArray(allowlistOrigins) && allowlistOrigins.length ? allowlistOrigins : []
  if (!originAllowed(targetUrl, allowlist)) {
    const badOrigin = (() => { try { return new URL(targetUrl).origin } catch { return String(targetUrl) } })()
    throw Object.assign(new Error(`Blocked off-allowlist origin ${badOrigin} rejected by allowlist.`), { blockedOrigin: badOrigin })
  }

  const binary = findBrowserBinary()
  if (!binary) {
    throw Object.assign(
      new Error('No local Chrome or Chromium browser was found on this computer. Install Google Chrome or Chromium (or set NIGHTSHIFT_BROWSER_BIN) to capture rendered UI screenshots.'),
      { code: 'NO_BROWSER' }
    )
  }

  const width = Math.min(4096, Math.max(240, Math.round(Number(viewportWidth) || 1440)))
  const height = Math.min(4096, Math.max(240, Math.round(Number(viewportHeight) || 900)))
  const port = await freeLocalPort()
  const profile = mkdtempSync(join(tmpdir(), 'ns-cdp-capture-'))
  const stderrChunks = []

  // Sandbox is intentionally preserved (no --no-sandbox); remote debugging is bound strictly to 127.0.0.1.
  const args = [
    '--headless=new',
    '--remote-debugging-address=127.0.0.1',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-default-apps',
    '--disable-component-update',
    '--metrics-recording-only',
    '--mute-audio',
    '--use-mock-keychain',
    '--password-store=basic',
    'about:blank'
  ]

  const proc = spawn(binary, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  proc.stderr?.on('data', chunk => {
    if (stderrChunks.length < 20) stderrChunks.push(chunk.toString('utf8'))
  })

  let procExited = false
  let exitCode = null
  const exitPromise = new Promise(resolve => {
    proc.once('exit', code => {
      procExited = true
      exitCode = code
      resolve(code)
    })
  })

  let ws = null
  try {
    // Wait for local DevTools JSON endpoint
    let pageTarget = null
    const readyDeadline = Date.now() + Math.min(timeoutMs, 10000)
    while (Date.now() < readyDeadline) {
      if (procExited) {
        const hint = stderrChunks.join('').trim().slice(-240)
        throw new Error(`Headless browser exited before ready (code ${exitCode})${hint ? `: ${hint}` : ''}`)
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) })
        if (res.ok) {
          const list = await res.json()
          pageTarget = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl)
          if (pageTarget) break
        }
      } catch {}
      await new Promise(r => setTimeout(r, 120))
    }
    if (!pageTarget) {
      throw new Error('Timed out waiting for local headless browser DevTools endpoint.')
    }

    ws = new WebSocket(pageTarget.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timed out connecting to browser DevTools socket.')), 5000)
      ws.onopen = () => { clearTimeout(t); resolve() }
      ws.onerror = err => { clearTimeout(t); reject(new Error(err?.message || 'Browser DevTools socket error')) }
    })

    let seq = 0
    const pending = new Map()
    const consoleErrors = []
    const blockedSubresources = []
    let blockedDocumentOrigin = null
    let documentStatus = 0
    let documentHeaders = {}
    let mainFrameId = null
    let resolveLoad = null
    let rejectLoad = null
    let loadFired = false
    let loadError = null
    const failLoad = err => {
      if (!loadError) loadError = err
      rejectLoad?.(err)
    }

    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id)
          reject(new Error(`CDP ${method} timed out`))
        }
      }, timeoutMs)
      pending.set(id, msg => {
        clearTimeout(timer)
        if (msg.error) reject(new Error(`CDP ${method}: ${msg.error.message}`))
        else resolve(msg.result)
      })
      ws.send(JSON.stringify({ id, method, params }))
    })

    const pushConsoleError = msg => {
      const clean = redact(String(msg || '').trim()).slice(0, 400)
      if (clean && consoleErrors.length < 50 && !consoleErrors.includes(clean)) consoleErrors.push(clean)
    }

    ws.onmessage = event => {
      let msg
      try { msg = JSON.parse(String(event.data)) } catch { return }
      if (msg.id && pending.has(msg.id)) {
        const fn = pending.get(msg.id)
        pending.delete(msg.id)
        fn(msg)
        return
      }
      const { method, params } = msg
      if (method === 'Fetch.requestPaused') {
        const reqUrl = params.request?.url || ''
        const allowed = reqUrl === 'about:blank' || reqUrl.startsWith('data:') || originAllowed(reqUrl, allowlist)
        if (allowed) {
          send('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {})
        } else {
          const badOrigin = (() => { try { return new URL(reqUrl).origin } catch { return reqUrl.slice(0, 120) } })()
          if (params.resourceType === 'Document') {
            blockedDocumentOrigin = badOrigin
            failLoad(Object.assign(
              new Error(`Blocked off-allowlist origin ${badOrigin} rejected by allowlist.`),
              { blockedOrigin: badOrigin }
            ))
          } else if (blockedSubresources.length < 20) {
            blockedSubresources.push(badOrigin)
          }
          send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
        }
        return
      }
      if (method === 'Network.responseReceived' && params.type === 'Document') {
        if (!mainFrameId || params.frameId === mainFrameId) {
          documentStatus = Number(params.response?.status || 0)
          documentHeaders = params.response?.headers ?? {}
        }
        return
      }
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
        const text = formatConsoleArgs(params.args)
        if (text) pushConsoleError(text)
        return
      }
      if (method === 'Runtime.exceptionThrown') {
        const ex = params.exceptionDetails
        const text = ex?.exception?.description || ex?.text || 'Uncaught page exception'
        pushConsoleError(text)
        return
      }
      if (method === 'Log.entryAdded' && params.entry?.level === 'error') {
        if (params.entry.text) pushConsoleError(params.entry.text)
        return
      }
      if (method === 'Page.loadEventFired') {
        loadFired = true
        resolveLoad?.()
        return
      }
      if (method === 'Network.loadingFailed' && params.type === 'Document') {
        if (!mainFrameId || params.frameId === mainFrameId) {
          if (blockedDocumentOrigin) {
            failLoad(Object.assign(
              new Error(`Blocked off-allowlist origin ${blockedDocumentOrigin} rejected by allowlist.`),
              { blockedOrigin: blockedDocumentOrigin }
            ))
          } else if (params.errorText) {
            failLoad(new Error(`Document load failed: ${params.errorText}`))
          }
        }
      }
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Network.enable')
    await send('Log.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 500
    })
    await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] })

    const loadDone = new Promise((resolve, reject) => {
      resolveLoad = resolve
      rejectLoad = reject
    })
    // Prevent Node unhandledRejection if a redirect/load fails before Page.navigate resolves.
    loadDone.catch(() => {})
    const navRes = await send('Page.navigate', { url: targetUrl })
    mainFrameId = navRes?.frameId ?? null
    if (loadError) throw loadError
    if (navRes?.errorText) {
      if (blockedDocumentOrigin) {
        throw Object.assign(
          new Error(`Blocked off-allowlist origin ${blockedDocumentOrigin} rejected by allowlist.`),
          { blockedOrigin: blockedDocumentOrigin }
        )
      }
      throw new Error(`Navigation failed: ${navRes.errorText}`)
    }

    if (!loadFired) {
      if (loadError) throw loadError
      let loadTimer = null
      try {
        await Promise.race([
          loadDone,
          new Promise((_, reject) => {
            loadTimer = setTimeout(() => reject(new Error(`Page load timed out after ${timeoutMs} ms`)), timeoutMs)
          })
        ])
      } finally {
        clearTimeout(loadTimer)
      }
    }

    if (blockedDocumentOrigin) {
      throw Object.assign(
        new Error(`Blocked off-allowlist origin ${blockedDocumentOrigin} rejected by allowlist.`),
        { blockedOrigin: blockedDocumentOrigin }
      )
    }

    // Brief paint & font settle so the captured screenshot matches what a person sees.
    await send('Runtime.evaluate', {
      expression: 'Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise(r => setTimeout(r, 400))])',
      awaitPromise: true,
      returnByValue: true
    }).catch(() => {})
    await new Promise(r => setTimeout(r, 120))

    const evalRes = await send('Runtime.evaluate', {
      expression: `(() => ({
        finalUrl: location.href,
        title: document.title || '',
        visibleText: (document.body?.innerText || '').slice(0, 8000),
        htmlSnippet: (document.documentElement?.outerHTML || '').slice(0, 2000),
        selectorFound: ${selector ? `Boolean(document.querySelector(${JSON.stringify(selector)}))` : 'null'}
      }))()`,
      returnByValue: true
    })
    const pageInfo = evalRes?.result?.value ?? {}
    const finalUrl = pageInfo.finalUrl || targetUrl
    if (!originAllowed(finalUrl, allowlist)) {
      const badOrigin = (() => { try { return new URL(finalUrl).origin } catch { return finalUrl } })()
      throw Object.assign(
        new Error(`Blocked off-allowlist origin ${badOrigin} rejected by allowlist.`),
        { blockedOrigin: badOrigin }
      )
    }

    if (documentStatus >= 400) {
      pushConsoleError(`HTTP ${documentStatus} loading ${finalUrl}`)
    }
    if (blockedSubresources.length > 0) {
      pushConsoleError(`Blocked off-allowlist subresource(s): ${[...new Set(blockedSubresources)].join(', ')}`)
    }

    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    const pngBase64 = shot?.data
    const decoded = pngBase64 ? decodePNG(pngBase64) : null
    if (!decoded) {
      throw new Error('Headless browser did not return a valid PNG screenshot.')
    }

    await send('Browser.close').catch(() => {})

    return {
      finalUrl,
      statusCode: documentStatus || 200,
      headers: documentHeaders,
      title: redact(pageInfo.title || ''),
      visibleText: redact(pageInfo.visibleText || ''),
      htmlSnippet: redact(pageInfo.htmlSnippet || ''),
      selectorFound: pageInfo.selectorFound,
      consoleErrors,
      pngBase64,
      width: decoded.width,
      height: decoded.height
    }
  } finally {
    try { ws?.close() } catch {}
    if (!procExited) {
      try { proc.kill('SIGTERM') } catch {}
      await Promise.race([
        exitPromise,
        new Promise(r => setTimeout(() => {
          if (!procExited) { try { proc.kill('SIGKILL') } catch {} }
          r()
        }, 1200))
      ])
    }
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
  }
}
