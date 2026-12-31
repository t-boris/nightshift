// How saved "Always allow" entries are labelled in the desktop settings window.
export function describeRule (entry, projects = []) {
  const rule = entry?.rule ?? entry ?? {}
  const what = rule.files ? 'File changes' : `${rule.command}${rule.exact ? '' : ' …'}`
  // The service sends a label that tells projects of one name apart.
  const project = entry?.projectId && projects.find(p => p.id === entry.projectId)
  const scope = entry?.projectId
    ? project ? project.label ?? project.name : 'Deleted project · inactive'
    : 'Everything on this computer'
  return { what, scope }
}
