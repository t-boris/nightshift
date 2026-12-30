/** An expected refusal with an HTTP status and a message safe to show the caller. */
export class HttpError extends Error {
  /** `reason` is a coarse cause of an outage (see outage.mjs), told to the caller next to the message. */
  constructor (status, message, reason) {
    super(message)
    this.status = status
    if (reason) this.reason = reason
  }
}
