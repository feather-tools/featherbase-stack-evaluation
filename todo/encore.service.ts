import { APIError, middleware } from "encore.dev/api";
import log from "encore.dev/log";
import { Service } from "encore.dev/service";
import { checkResponses } from "./contract";

// Encore sends an unexpected error's own text (e.g. a database error) in the
// response's `internal_message`. Replace such errors so no internals leak,
// after logging the original for whoever runs the app.
const hideInternals = middleware(async (req, next) => {
  try {
    return await next(req);
  } catch (err) {
    if (err instanceof APIError) throw err;
    log.error(err, "unexpected error");
    throw APIError.internal("the request could not be completed");
  }
});

// hideInternals runs first, so it wraps the contract check; the check's own
// APIError passes through unchanged.
export default new Service("todo", { middlewares: [hideInternals, checkResponses] });
