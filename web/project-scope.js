// Shared project scope adapter for workbench state, stale-response guarding and per-tab focus/row memory.

export function createProjectScope () {
  let scopeGeneration = 0
  let openSeq = 0
  let logSeq = 0
  let currentProject = ''
  let snapshot = null
  let loading = false
  let error = null
  let logTaskId = ''
  let logState = null

  return {
    generation: () => scopeGeneration,
    project: () => currentProject,
    snapshot: () => snapshot,
    loading: () => loading,
    error: () => error,
    logState: () => logState,

    reset (nextProject = '') {
      scopeGeneration += 1
      openSeq += 1
      logSeq += 1
      currentProject = nextProject
      snapshot = null
      loading = false
      error = null
      logTaskId = ''
      logState = null
    },

    async open (api, projectId, { force = false } = {}) {
      if (!projectId) {
        this.reset('')
        return { ok: false, stale: false, data: null }
      }
      if (currentProject !== projectId) {
        this.reset(projectId)
      } else if (!force && snapshot && snapshot.project?.id === projectId) {
        return { ok: true, stale: false, data: snapshot }
      }
      const scopeToken = scopeGeneration
      const seq = ++openSeq
      loading = !snapshot
      error = null
      try {
        const data = await api(`/api/projects/${encodeURIComponent(projectId)}/workbench`)
        if (scopeToken !== scopeGeneration || seq !== openSeq || currentProject !== projectId) {
          return { ok: false, stale: true, data: null }
        }
        snapshot = data
        loading = false
        error = null
        return { ok: true, stale: false, data }
      } catch (err) {
        if (scopeToken !== scopeGeneration || seq !== openSeq || currentProject !== projectId) {
          return { ok: false, stale: true, data: null }
        }
        loading = false
        error = err.message || 'Could not load project workbench.'
        return { ok: false, stale: false, data: null, error }
      }
    },

    async loadTaskLog (api, taskId, { force = false } = {}) {
      if (!taskId) { logTaskId = ''; logState = null; return null }
      if (!force && logTaskId === taskId && logState && !logState.loading) return logState
      const scopeToken = scopeGeneration
      const seq = ++logSeq
      logTaskId = taskId
      logState = { taskId, loading: true, error: null, task: null, outputs: [] }
      try {
        const [task, out] = await Promise.all([
          api(`/api/tasks/${encodeURIComponent(taskId)}`),
          api(`/api/tasks/${encodeURIComponent(taskId)}/output?after=0`).catch(() => ({ outputs: [] }))
        ])
        if (scopeToken !== scopeGeneration || seq !== logSeq || logTaskId !== taskId) return null
        logState = { taskId, loading: false, error: null, task, outputs: out.outputs ?? [] }
        return logState
      } catch (err) {
        if (scopeToken !== scopeGeneration || seq !== logSeq || logTaskId !== taskId) return null
        logState = { taskId, loading: false, error: err.message || 'Could not read task log.', task: null, outputs: [] }
        return logState
      }
    },

    remember (panel, key, value) {
      panel?.put(`wb.${key}`, value)
    },

    recall (panel, key, fallback = null) {
      return panel?.get(`wb.${key}`) ?? fallback
    }
  }
}
