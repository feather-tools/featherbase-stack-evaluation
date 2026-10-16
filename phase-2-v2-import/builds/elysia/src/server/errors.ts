// Domain errors thrown by modules (they run in requests and in the job alike) and mapped to
// statuses once, in the app's onError (FRAMEWORK-USAGE.md, "Departures").
export class Refused extends Error {
  status = 422
}
export class NotFound extends Error {
  status = 404
  constructor(message = 'Not found.') {
    super(message)
  }
}
export class Forbidden extends Error {
  status = 403
  constructor(message = "You don't have the right to do this.") {
    super(message)
  }
}
export class Conflict extends Error {
  status = 409
}
/** A running import holds the table longer than a request waits: try again in a moment (Q27, V10). */
export class Busy extends Error {
  status = 423
}
