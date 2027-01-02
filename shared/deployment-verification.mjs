// Environment revision verification and smoke-check evaluation (F110).
// Ported from MarkView MarkView/Models/Deployments/DeploymentVerification.swift and SmokeChecks.swift
// at commit 1f99a29956f132d3f1acf76708c2b69495e5ac4f (MIT License, Copyright (c) 2026 Boris).
// NightShift Wave 1 hardening: requires exact full 40-char (or 64-char SHA-256) hex SHA match
// (short prefixes do NOT silently pass unless independently resolved to a unique full SHA beforehand).

const FULL_SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i

export function normalizeRevision (raw) {
  return typeof raw === 'string' ? raw.trim() : ''
}

export function isFullHexSha (text) {
  return FULL_SHA.test(normalizeRevision(text))
}

export function shortRevision (revision) {
  const clean = normalizeRevision(revision)
  return isFullHexSha(clean) ? clean.slice(0, 12) : clean
}

/**
 * Compare expected and observed revisions strictly.
 * Unlike MarkView's loose prefix matcher, NightShift requires exact full 40/64-char hex SHAs
 * so a colliding or unverified short prefix cannot release a deployment gate.
 */
export function compareRevisions (expected, observed) {
  const exp = normalizeRevision(expected).toLowerCase()
  const obs = normalizeRevision(observed).toLowerCase()
  if (!exp && !obs) return 'unknownBoth'
  if (!exp) return 'unknownExpected'
  if (!obs) return 'unknownObserved'
  if (!isFullHexSha(exp) || !isFullHexSha(obs)) return 'mismatch'
  return exp === obs ? 'matched' : 'mismatch'
}

/**
 * Evaluate owner-selected required smoke checks strictly from THIS observation's `currentResults`
 * (never carrying over passing results from an earlier observation).
 * - Empty required set -> Unknown
 * - Any required check failed -> Failed (even if another required check is unavailable)
 * - No required check failed and at least one unavailable -> Unknown
 * - Nonempty required set and every required check ok -> Pass
 * - Checks outside requiredCheckIDs have no effect
 */
export function evaluateSmokeChecks (requiredCheckIDs = [], currentResults = [], titlesByID = {}) {
  const seen = new Set()
  const required = []
  for (const id of requiredCheckIDs) {
    const clean = String(id ?? '').trim()
    if (clean && !seen.has(clean)) { seen.add(clean); required.push(clean) }
  }
  if (!required.length) {
    return {
      outcome: 'Unknown',
      requiredCheckIDs: [],
      passedIDs: [],
      failedIDs: [],
      unavailableIDs: [],
      summary: 'No required smoke checks selected.'
    }
  }
  const byId = new Map()
  for (const result of currentResults) {
    if (result?.id) byId.set(String(result.id), result)
  }
  const passedIDs = []
  const failedIDs = []
  const unavailableIDs = []
  for (const id of required) {
    const entry = byId.get(id)
    if (!entry || entry.status === 'unknown') unavailableIDs.push(id)
    else if (entry.status === 'ok') passedIDs.push(id)
    else if (entry.status === 'fail') failedIDs.push(id)
    else unavailableIDs.push(id)
  }
  const label = id => (titlesByID[id] ?? '').trim() || id
  let outcome, summary
  if (failedIDs.length) {
    const suffix = unavailableIDs.length ? ` (${unavailableIDs.length} unavailable)` : ''
    outcome = 'Failed'
    summary = `Required check${failedIDs.length === 1 ? '' : 's'} failed: ${failedIDs.map(label).join(', ')}${suffix}.`
  } else if (unavailableIDs.length) {
    outcome = 'Unknown'
    summary = `Required check${unavailableIDs.length === 1 ? '' : 's'} unavailable in current observation: ${unavailableIDs.map(label).join(', ')}.`
  } else {
    outcome = 'Pass'
    summary = `${passedIDs.length} of ${passedIDs.length} required smoke check${passedIDs.length === 1 ? '' : 's'} passed.`
  }
  return { outcome, requiredCheckIDs: required, passedIDs, failedIDs, unavailableIDs, summary }
}

/** Whether an observation qualifies to release a deployment/workflow gate. */
export function qualifiesDeploymentGate (observation) {
  return Boolean(
    observation &&
    observation.status === 'succeeded' &&
    observation.comparison === 'matched' &&
    observation.healthReady === true &&
    observation.smokeOutcome === 'Pass'
  )
}
