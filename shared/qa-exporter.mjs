// Standalone Playwright regression bundle exporter with secret-leak guard (F111).
// Ported from MarkView MarkView/Models/QA/QARegressionExporter.swift
// at commit 1f99a29956f132d3f1acf76708c2b69495e5ac4f (MIT License, Copyright (c) 2026 Boris).
// Produces readable @playwright/test files runnable locally and in CI with zero NightShift dependency.

const SECRET_PATTERNS = [
  { name: 'Bearer token', pattern: /Bearer\s+[A-Za-z0-9._-]{16,}/i },
  { name: 'GitHub token', pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: 'OpenAI/Anthropic key', pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Private key header', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'Session cookie', pattern: /\bns_session=[A-Za-z0-9._-]{12,}/i },
  { name: 'URL credentials', pattern: /https?:\/\/[^/\s:@]+:[^/\s@]+@/i }
]

export function safeSlug (raw) {
  return String(raw ?? 'regression')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'regression'
}

export function scrubUrl (rawUrl) {
  try {
    const parsed = new URL(String(rawUrl))
    parsed.username = ''
    parsed.password = ''
    for (const key of [...parsed.searchParams.keys()]) {
      if (/token|key|secret|password|auth|session|cookie/i.test(key)) {
        parsed.searchParams.set(key, 'REDACTED')
      }
    }
    return parsed.href
  } catch {
    return String(rawUrl ?? '')
  }
}

export function scanForLeakedSecrets (files) {
  const findings = []
  for (const file of files) {
    if (typeof file.content !== 'string') continue
    for (const rule of SECRET_PATTERNS) {
      if (rule.pattern.test(file.content)) {
        findings.push(`${file.relativePath}: ${rule.name}`)
      }
    }
  }
  return findings
}

function jsString (value) {
  return JSON.stringify(String(value ?? ''))
}

function renderSpec ({ scenario, run, cleanTargetUrl }) {
  const steps = Array.isArray(scenario.steps) ? scenario.steps : []
  const lines = [
    `// Exported from NightShift End-to-End QA (scenario ${scenario.id} v${scenario.version}, run ${run.id})`,
    `// Observed SHA: ${run.observedSha || run.expectedSha || 'unrecorded'}`,
    `import { test, expect } from '@playwright/test'`,
    ``,
    `const BASE_URL = process.env.QA_BASE_URL || ${jsString(cleanTargetUrl)}`,
    ``,
    `test(${jsString(`${scenario.name} (v${scenario.version})`)}, async ({ page, request }) => {`
  ]

  for (const [idx, step] of steps.entries()) {
    const stepLabel = step.title || step.label || `Step ${idx + 1}`
    lines.push(`  await test.step(${jsString(stepLabel)}, async () => {`)
    if (scenario.kind === 'api' || step.kind === 'api') {
      const method = String(step.method || 'GET').toUpperCase()
      const path = String(step.path || '/')
      const targetExpr = path.startsWith('http://') || path.startsWith('https://')
        ? jsString(scrubUrl(path))
        : `new URL(${jsString(path)}, BASE_URL).href`
      const opts = []
      if (step.body !== undefined && step.body !== null && method !== 'GET' && method !== 'HEAD') {
        opts.push(`data: ${JSON.stringify(step.body)}`)
      }
      lines.push(`    const res = await request.fetch(${targetExpr}, { method: ${jsString(method)}${opts.length ? ', ' + opts.join(', ') : ''} })`)
      if (step.expectStatus !== undefined && step.expectStatus !== null) {
        lines.push(`    expect(res.status()).toBe(${Number(step.expectStatus)})`)
      }
      if (step.expectText) {
        lines.push(`    expect(await res.text()).toContain(${jsString(step.expectText)})`)
      }
      if (step.expectJsonPath) {
        lines.push(`    const body = await res.json()`)
        lines.push(`    const actual = ${jsString(step.expectJsonPath)}.split('.').reduce((acc, k) => acc?.[k], body)`)
        if (step.expectEquals !== undefined) {
          lines.push(`    expect(actual).toEqual(${JSON.stringify(step.expectEquals)})`)
        } else {
          lines.push(`    expect(actual).toBeDefined()`)
        }
      }
    } else {
      const path = step.path || '/'
      if (step.kind === 'goto' || idx === 0) {
        const targetExpr = path.startsWith('http://') || path.startsWith('https://')
          ? jsString(scrubUrl(path))
          : `new URL(${jsString(path)}, BASE_URL).href`
        lines.push(`    const response = await page.goto(${targetExpr}, { waitUntil: 'domcontentloaded' })`)
        if (step.expectStatus) lines.push(`    expect(response?.status()).toBe(${Number(step.expectStatus)})`)
      }
      if (step.kind === 'click' && step.selector) {
        lines.push(`    await page.locator(${jsString(step.selector)}).click()`)
      }
      if (step.kind === 'fill' && step.selector) {
        const valExpr = step.envVarName
          ? `process.env[${jsString(step.envVarName)}] ?? ''`
          : jsString(step.value ?? '')
        lines.push(`    await page.locator(${jsString(step.selector)}).fill(${valExpr})`)
      }
      if (step.expectText) {
        if (step.selector) {
          lines.push(`    await expect(page.locator(${jsString(step.selector)})).toContainText(${jsString(step.expectText)})`)
        } else {
          lines.push(`    await expect(page.locator('body')).toContainText(${jsString(step.expectText)})`)
        }
      }
    }
    lines.push(`  })`)
  }
  lines.push(`})`, ``)
  return lines.join('\n')
}

function renderConfig () {
  return [
    `import { defineConfig } from '@playwright/test'`,
    `export default defineConfig({`,
    `  testDir: '.',`,
    `  retries: process.env.CI ? 1 : 0,`,
    `  use: { headless: true, trace: 'retain-on-failure', screenshot: 'only-on-failure' }`,
    `})`,
    ``
  ].join('\n')
}

function renderReadme ({ scenario, run, specFileName, cleanTargetUrl }) {
  return [
    `# Playwright Regression: ${scenario.name}`,
    ``,
    `- Scenario ID: \`${scenario.id}\` (version ${scenario.version})`,
    `- Source QA Run: \`${run.id}\` (${run.status})`,
    `- Target URL: \`${cleanTargetUrl}\``,
    `- Observed SHA: \`${run.observedSha || run.expectedSha || 'unrecorded'}\``,
    ``,
    `## Run locally`,
    ``,
    `\`\`\`sh`,
    `npx playwright test --config=playwright.config.mjs ${specFileName}`,
    `\`\`\``,
    ``
  ].join('\n')
}

/** Generate a standalone Playwright regression test bundle from a QA scenario and run. */
export function exportPlaywrightRegression ({ scenario, run }) {
  const slug = safeSlug(scenario.name || scenario.id)
  const specFileName = `${slug}.spec.mjs`
  const cleanTargetUrl = scrubUrl(run.targetUrl || scenario.targetUrl)
  const files = [
    { relativePath: specFileName, content: renderSpec({ scenario, run, cleanTargetUrl }), encoding: 'utf8' },
    { relativePath: 'playwright.config.mjs', content: renderConfig(), encoding: 'utf8' },
    { relativePath: 'README.md', content: renderReadme({ scenario, run, specFileName, cleanTargetUrl }), encoding: 'utf8' }
  ]
  const visualStep = (run.stepResults ?? []).find(s => s.screenshotPngBase64)
  if (visualStep?.screenshotPngBase64) {
    files.push({ relativePath: 'reference.png', content: visualStep.screenshotPngBase64, encoding: 'base64' })
  }
  const leaks = scanForLeakedSecrets(files)
  if (leaks.length) {
    const err = new Error(`Export refused because generated files appear to contain secrets: ${leaks.join(', ')}.`)
    err.code = 'SECRET_LEAK'
    throw err
  }
  return {
    specFileName,
    localRunCommand: `npx playwright test --config=playwright.config.mjs ${specFileName}`,
    ciRunCommand: `CI=true npx playwright test --config=playwright.config.mjs ${specFileName}`,
    files
  }
}
