/** An expected refusal with an HTTP status and a message safe to show the caller. */
export class HttpError extends Error {
  constructor (status, message) {
    super(message)
    this.status = status
  }
}
