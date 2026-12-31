import { workerSettings } from './worker-settings.mjs'
import { labelsOf } from './routing.mjs'
// Validation of a workflow graph before it is published (F53). Every path is bounded and keeps its checks.
export const KINDS = ['agent', 'check', 'approval']
export const ROLES = ['plan', 'implement', 'review']
const ID = /^[a-z][a-z0-9-]{0,30}$/

/** Every step reachable backwards from `id`. With `passedOnly`, only along successful edges. */
export function ancestors (steps, id, passedOnly = false, seen = new Set()) {
  for (const edge of steps.find(s => s.id === id)?.after ?? []) {
    if (seen.has(edge.step) || (passedOnly && edge.on === 'failed')) continue
    seen.add(edge.step)
    ancestors(steps, edge.step, passedOnly, seen)
  }
  return seen
}

/** Keep the known fields only, so that what is published is exactly what runs. */
export function normalize (definition, withSettings = true) {
  const steps = Array.isArray(definition?.steps) ? definition.steps.slice(0, 31) : []
  const string = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : ''
  return {
    steps: steps.map(step => {
      const settings = withSettings && step?.kind === 'agent' ? workerSettings(step.settings) : {}
      return {
        id: string(step?.id, 40),
        name: string(step?.name, 100) || string(step?.id, 40),
        kind: step?.kind,
        ...(step?.kind === 'agent'
          ? { role: step.role, ...(step.roleId && { roleId: step.roleId }), agents: (Array.isArray(step.agents) ? step.agents : []).map(a => string(a, 40)).filter(Boolean) }
          : {}),
        ...(Object.keys(settings).length ? { settings } : {}),
        ...(step?.kind === 'check' || step?.role === 'implement' ? { command: string(step.command, 2000) } : {}),
        instruction: string(step?.instruction, 4000),
        ...(step?.labels === undefined ? {} : { labels: labelsOf(step.labels) }),
        after: (Array.isArray(step?.after) ? step.after : []).map(edge =>
          ({ step: string(edge?.step ?? edge, 40), on: edge?.on === 'failed' ? 'failed' : 'passed' })),
        ...(step?.retry?.step ? { retry: { step: string(step.retry.step, 40), max: step.retry.max } } : {})
      }
    })
  }
}

/** Why the graph may not run. `eligible` says whether any connected computer offers an agent. */
export function validate (definition, eligible = () => true) {
  const { steps } = definition
  const problems = []
  const report = (step, message) => problems.push({ step: step?.id ?? null, message })
  if (!steps.length || steps.length > 30) return [{ step: null, message: 'A workflow has 1 to 30 steps' }]

  const ids = new Set()
  for (const step of steps) {
    if (!ID.test(step.id)) report(step, `"${step.id}" is not a step id: use lowercase letters, digits and dashes`)
    if (ids.has(step.id)) report(step, `Two steps are called ${step.id}`)
    ids.add(step.id)
    if (!KINDS.includes(step.kind)) report(step, `${step.name}: choose agent, check or approval`)
  }
  for (const step of steps) {
    for (const edge of step.after) {
      if (!ids.has(edge.step)) report(step, `${step.name} waits for "${edge.step}", which does not exist`)
      const from = steps.find(s => s.id === edge.step)
      if (edge.on === 'failed' && from?.role === 'plan') report(step, `${step.name}: a plan cannot fail into a branch`)
    }
  }
  for (const step of steps) {
    if (ancestors(steps, step.id).has(step.id)) {
      report(step, `${step.name} waits for itself through a cycle. Only a repair with a limit may go back`)
    }
  }
  if (problems.length) return problems

  for (const step of steps) {
    if (step.kind === 'agent') {
      if (!ROLES.includes(step.role)) report(step, `${step.name}: choose plan, implement or review`)
      if (!step.instruction) report(step, `${step.name} has no instruction`)
      if (!step.agents.some(eligible)) {
        report(step, `${step.name} has no eligible agent: none of ${step.agents.join(', ') || 'none chosen'} is ready on a paired computer`)
      }
      if (step.role === 'review' && ![...ancestors(steps, step.id)].some(id => steps.find(s => s.id === id).role === 'implement')) {
        report(step, `${step.name} reviews a change, so it must come after an implement step`)
      }
    }
    if (step.kind === 'check' && !step.command) report(step, `${step.name} has no command`)
    if (step.retry) {
      const target = steps.find(s => s.id === step.retry.step)
      if (step.kind !== 'check' && step.role !== 'review') report(step, `${step.name}: only a check or a review starts a repair`)
      if (target?.role !== 'implement' || !ancestors(steps, step.id, true).has(target.id)) {
        report(step, `${step.name} must repair an implement step that comes before it`)
      }
      if (!Number.isInteger(step.retry.max) || step.retry.max < 1 || step.retry.max > 5) {
        report(step, `${step.name}: an unbounded repair loop is refused. Set a limit from 1 to 5`)
      }
    }
  }

  // All changes go onto one branch, so two of them cannot run side by side.
  const changes = steps.filter(s => s.role === 'implement')
  for (const [index, one] of changes.entries()) {
    for (const other of changes.slice(index + 1)) {
      if (!ancestors(steps, one.id).has(other.id) && !ancestors(steps, other.id).has(one.id)) {
        report(one, `${one.name} and ${other.name} would change the code in parallel. Order them`)
      }
    }
  }

  // No successful path may end without the checks and approvals of the graph.
  const onFailurePath = step => step.after.some(e => e.on === 'failed') ||
    [...ancestors(steps, step.id)].some(id => steps.find(s => s.id === id).after.some(e => e.on === 'failed'))
  const gates = steps.filter(s => (s.kind !== 'agent' || s.role === 'review') && !onFailurePath(s))
  const ends = steps.filter(s => !onFailurePath(s) && !steps.some(o => o.after.some(e => e.step === s.id && e.on === 'passed')))
  for (const end of ends) {
    const passed = ancestors(steps, end.id, true)
    for (const gate of gates) {
      if (gate.id !== end.id && !passed.has(gate.id)) report(gate, `${end.name} can be reached without passing ${gate.name}`)
    }
  }
  return problems
}
