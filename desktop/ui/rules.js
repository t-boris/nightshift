// How saved "Always allow" entries are labelled in the desktop settings window.
export function describeRule (entry, projects = []) {
  const rule = entry?.rule ?? entry ?? {}
  const what = rule.files ? 'File changes' : `${rule.command}${rule.exact ? '' : ' …'}`
  const scope = entry?.projectId
    ? projects.find(p => p.id === entry.projectId)?.name ?? 'Deleted project · inactive'
    : 'Everything on this computer'
  return { what, scope }
}
