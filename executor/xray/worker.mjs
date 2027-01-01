// Read-only static X-Ray worker for the NightShift Mac executor (F49, F06/F23).
// Runs strictly outside the coding-agent runner: zero provider calls, zero token spend,
// verifies online lease, local policy, repo ID, canonical Git remote, and exact commit object before any read.
import { join } from 'node:path'
import { repositoryAddress } from '../../shared/address.mjs'
import { sha256 } from '../../shared/protocol.mjs'
import { gitAddress } from '../git.mjs'
import { OutputRedactor } from '../output-redaction.mjs'
import { readJson } from '../state.mjs'
import { readCommitDiff, readTreeBlobs, verifyCommit } from './git-reader.mjs'
import { analyzeSnapshot } from './index.mjs'
import { analyzePRWorkflowImpact } from './pr-impact.mjs'

const repoIdOf = (deviceId, path) => `repo_${sha256(`${deviceId}\n${path}`).slice(0, 16)}`
const logEntry = (message, level = 'info') => ({ at: new Date().toISOString(), level, message: String(message).slice(0, 600) })

function localPolicyAllows (home, repositoryId) {
  const policy = readJson(join(home, 'xray-policy.json'), null)
  if (!policy || typeof policy !== 'object') return { ok: true }
  if (policy.disabled === true) return { ok: false, reason: 'Static Code Analyzer is disabled by local policy on this computer.' }
  if (Array.isArray(policy.denyRepositories) && policy.denyRepositories.includes(repositoryId)) {
    return { ok: false, reason: 'This repository is excluded by local Code Analyzer policy on this computer.' }
  }
  return { ok: true }
}

/**
 * Claim and execute at most one queued static X-Ray job for this executor.
 * Returns true if a job was claimed (even if blocked/failed), false if queue was empty.
 */
export async function processXRayRun ({ home, pairing, call, log = () => {}, repositories }) {
  const claimed = await call('/api/executor/xray/claim', { method: 'POST', body: {} })
  const run = claimed?.run
  if (!run) return false

  const logs = []
  const note = (msg, level = 'info') => { logs.push(logEntry(msg, level)); log(`X-Ray ${run.id}: ${msg}`) }
  const finish = async (status, { reason = null, nextAction = null, result = null } = {}) => {
    await call(`/api/executor/xray/${run.id}/finish`, {
      method: 'POST',
      body: { leaseId: run.leaseId, generation: run.generation, status, reason, nextAction, logs, result }
    }).catch(error => log(`X-Ray ${run.id}: could not post result: ${error.message}`))
  }

  try {
    // 1. Online lease & grant re-verification BEFORE reading anything locally.
    const preLease = await call(`/api/executor/xray/${run.id}/renew`, {
      method: 'POST',
      body: { leaseId: run.leaseId, generation: run.generation }
    })
    if (!preLease?.ok) {
      note(`Lease refused before local read: ${preLease?.reason ?? 'revoked'}`, 'warn')
      return true
    }

    // 2. Local owner policy & locally registered repository ID check (never trusts server paths!).
    const policy = localPolicyAllows(home, run.repositoryId)
    if (!policy.ok) {
      note(policy.reason, 'warn')
      await finish('blocked', { reason: policy.reason, nextAction: 'change_computer' })
      return true
    }

    const repo = repositories.find(r => repoIdOf(pairing.deviceId, r.path) === run.repositoryId)
    if (!repo) {
      const reason = 'This computer does not have a permitted local copy for that repository.'
      note(reason, 'warn')
      await finish('blocked', { reason, nextAction: 'prepare_copy' })
      return true
    }

    // 3. Canonical Git remote identity check.
    if (run.expectedGitAddress) {
      const actualAddress = repositoryAddress(await gitAddress(repo.path))
      const expected = repositoryAddress(run.expectedGitAddress)
      if (expected && actualAddress !== expected) {
        const reason = 'The local copy now points to a different Git repository address.'
        note(reason, 'warn')
        await finish('failed', { reason, nextAction: 'resolve_again' })
        return true
      }
    }

    // 4. Exact commit object verification (never silently falls back to HEAD or another branch).
    await verifyCommit(repo.path, run.resolvedSha)
    note(`Verified commit ${run.resolvedSha.slice(0, 12)} in permitted copy ${repo.name}`)

    const redactor = new OutputRedactor({ files: run.secretFiles ?? [] })
    try { redactor.open(repo.path) } catch {}

    let result
    if (run.kind === 'pr_impact') {
      if (!run.baseSha || !run.headSha) throw new Error('PR Impact requires both base and head SHAs.')
      await verifyCommit(repo.path, run.baseSha)
      await verifyCommit(repo.path, run.headSha)
      note(`Reading base ${run.baseSha.slice(0, 12)} and head ${run.headSha.slice(0, 12)} objects`)

      const [baseTree, headTree, diff] = await Promise.all([
        readTreeBlobs(repo.path, run.baseSha, { secretFiles: run.secretFiles ?? [] }),
        readTreeBlobs(repo.path, run.headSha, { secretFiles: run.secretFiles ?? [] }),
        readCommitDiff(repo.path, run.baseSha, run.headSha)
      ])
      const baseRevs = Object.fromEntries([...baseTree.files.entries()].map(([p, f]) => [p, f]))
      const headRevs = Object.fromEntries([...headTree.files.entries()].map(([p, f]) => [p, f]))

      const prImpact = analyzePRWorkflowImpact({
        diffText: redactor.text(diff.diffText),
        scenarios: run.workflows ?? [],
        revisions: { base: baseRevs, head: headRevs, originByPathAndHash: {} },
        qa: { links: run.qaLinks ?? [], scenarios: run.qaScenarios ?? [] },
        repoId: run.projectRepositoryId,
        baseSha: run.baseSha,
        headSha: run.headSha
      })
      const snap = prImpact.snapshot
      result = {
        ...snap,
        excerpts: redactExcerpts(snap?.excerpts ?? {}, redactor),
        prImpact: {
          baseSha: prImpact.baseSha,
          headSha: prImpact.headSha,
          coverage: prImpact.coverage,
          emptyStateMessage: prImpact.emptyStateMessage,
          hits: prImpact.hits,
          incompleteWorkflows: prImpact.incompleteWorkflows,
          staleEvidence: prImpact.staleEvidence,
          files: prImpact.files,
          dependencies: prImpact.dependencies,
          diffText: prImpact.diffText,
          diffTruncated: diff.truncated
        },
        providerCalls: 0,
        tokensUsed: 0
      }
      note(`Static PR Impact complete: ${prImpact.files.length} changed files, ${prImpact.hits.direct.length} direct / ${prImpact.hits.indirect.length} indirect hits (0 model tokens)`)
    } else {
      const tree = await readTreeBlobs(repo.path, run.resolvedSha, { secretFiles: run.secretFiles ?? [] })
      const texts = {}
      const blobs = {}
      for (const [relPath, entry] of tree.files) {
        texts[relPath] = entry.text
        blobs[relPath] = { blobId: entry.blobId, sha256: entry.sha256 }
      }
      note(`Read ${tree.files.size} tracked blobs (${tree.skipped.length} skipped) from commit ${run.resolvedSha.slice(0, 12)}`)
      const snap = analyzeSnapshot({
        texts,
        blobs,
        skipped: tree.skipped,
        repoId: run.projectRepositoryId,
        sha: run.resolvedSha
      })
      result = {
        ...snap,
        excerpts: redactExcerpts(snap.excerpts, redactor),
        providerCalls: 0,
        tokensUsed: 0
      }
      note(`Static analysis complete: ${snap.counts.files} files, ${snap.counts.components} components, ${snap.counts.relations} relations, ${snap.counts.unresolved} unresolved (0 model tokens)`)
    }

    // 5. Re-verify online lease right before uploading output so a revoked grant rejects late output cleanly.
    const postLease = await call(`/api/executor/xray/${run.id}/renew`, {
      method: 'POST',
      body: { leaseId: run.leaseId, generation: run.generation }
    })
    if (!postLease?.ok) {
      note(`Lease invalidated before upload: ${postLease?.reason ?? 'revoked'}`, 'warn')
      return true
    }

    await finish('succeeded', { result })
    return true
  } catch (error) {
    const message = error?.message || 'Static analysis failed'
    note(message, 'error')
    const nextAction = /not available in this local copy/i.test(message) ? 'resolve_again' : 'retry'
    await finish('failed', { reason: message, nextAction })
    return true
  }
}

function redactExcerpts (excerpts, redactor) {
  const out = {}
  for (const [key, item] of Object.entries(excerpts ?? {})) {
    out[key] = {
      ...item,
      lines: (item.lines ?? []).map(l => ({ line: l.line, text: redactor.text(l.text) }))
    }
  }
  return out
}
