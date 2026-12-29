// How closely a change needs to be looked at (F60). Plain rules, shown to the reviewer with their reason.
const SENSITIVE = /auth|secur|crypt|passw|secret|token|session|permission|migration|\.sql$|^\.github\/|deploy|dockerfile|compose|package(-lock)?\.json$|\.env/i

export function assessRisk (result) {
  const files = result?.files ?? []
  const changed = (result?.diff ?? '').split('\n').filter(l => /^[+-](?![+-]{2})/.test(l)).length
  const reasons = []
  let level = 'low'
  const raise = (to, reason) => {
    reasons.push(reason)
    if (to === 'high' || level === 'low') level = to
  }
  const sensitive = files.filter(f => SENSITIVE.test(f.path)).map(f => f.path)
  if (sensitive.length) raise('high', `Touches sensitive files: ${sensitive.slice(0, 5).join(', ')}`)
  if (result?.diffTruncated || changed > 400) raise('high', `Large change: ${changed} or more changed lines`)
  else if (changed > 100 || files.length > 5) raise('medium', `${changed} changed lines in ${files.length} files`)
  if (files.some(f => /test|spec/i.test(f.path))) raise('medium', 'Changes tests, so a passing run proves less')
  if (!reasons.length) reasons.push(`${changed} changed lines in ${files.length} files, none sensitive`)
  return { level, reasons, changedLines: changed, files: files.length }
}
