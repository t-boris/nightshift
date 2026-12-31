function reset (value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

export function claudePlanLimit (message) {
  const info = message?.rate_limit_info
  if (message?.type !== 'rate_limit_event' || info?.status !== 'rejected' ||
      !['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'].includes(info.rateLimitType ?? info.rate_limit_type)) return null
  return { resetAt: reset(info.resetsAt ?? info.resets_at) }
}

export function codexPlanLimit (error, windows) {
  if (error?.codexErrorInfo !== 'usageLimitExceeded') return null
  const resetAt = [windows?.primary, windows?.secondary]
    .filter(window => window?.usedPercent >= 100)
    .map(window => reset(window.resetsAt)).filter(Boolean)
  return { resetAt: resetAt.length ? Math.max(...resetAt) : null }
}
