// Why the service could not answer, in a few words that name the part that failed: the database, a time limit,
// a schema that is not current. Only a coarse cause is ever told: never a host, a name, a query or a message of the driver.

export const WORDS = {
  not_ready: 'The service is starting and not ready yet',
  schema: 'The database schema is not at this build’s version: a migration is pending',
  database: 'The service cannot reach its database',
  database_timeout: 'The database took too long to answer',
  database_quota: 'The plan of the database has run out of its allowance, so the database provider stopped it',
  internal: 'The service failed while handling the request'
}

/** One of the causes above for an error thrown while a request was handled or while the service was getting ready. */
export function causeOf (error) {
  if (Object.hasOwn(WORDS, error?.reason)) return error.reason
  const code = String(error?.code ?? error?.cause?.code ?? '')
  const message = String(error?.message ?? '')
  // The database provider refuses connections until the allowance renews or the plan changes. Trying again does not help.
  if (code === '53000' || /exceeded the .*quota/i.test(message)) return 'database_quota'
  if (code === '57014' || /Query read timeout|statement timeout|canceling statement/i.test(message)) return 'database_timeout'
  if (/^(ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE|57P0[123]|53300|08)/.test(code) ||
      /Connection terminated|connection error|timeout exceeded when trying to connect|database system is (starting up|shutting down)|too many (clients|connections)/i.test(message)) return 'database'
  return 'internal'
}
