// The one rule, shared by the service and the executor, for whether an agent may work in a folder (F15).

/** What a folder permits until its owner says otherwise. */
export const DEFAULT_DESTINATIONS = ['openai']

/** Why `agentId` cannot take work in a folder right now, or null when it can. */
export function blockReason (agents, agentId, destinations, deviceName) {
  if (!agents) return `${deviceName} has not reported its agents yet`
  const agent = agents.find(a => a.id === agentId)
  if (!agent) return `${deviceName} does not support the agent "${agentId}"`
  if (!agent.available) return `${agent.name} on ${deviceName} cannot be used: ${agent.reason ?? 'not available'}`
  if (!destinations.includes(agent.destination)) {
    return `${agent.name} sends project material to "${agent.destination}", which this folder does not permit`
  }
  return null
}

/** Why a chosen model, mode or skill cannot be honored on the computer that would run it. */
export function workerBlock (agent, settings, deviceName) {
  if (!settings?.model && !settings?.permission && !settings?.skills?.length) return null
  if (!agent?.workerSettings) return `Update the executor on ${deviceName} to use these agent settings`
  if (settings.model && !agent.models?.includes(settings.model)) {
    return `${agent.name} on ${deviceName} does not offer model "${settings.model}"`
  }
  const missing = settings.skills?.find(name => !agent.skills?.some(skill => skill.name === name))
  if (missing) return `${agent.name} on ${deviceName} does not offer skill "${missing}"`
  if (settings.permission === 'full' && agent.fullAccess !== true) {
    return `Full access for ${agent.name} is not allowed on ${deviceName}`
  }
  return null
}
