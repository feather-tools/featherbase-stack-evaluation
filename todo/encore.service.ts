import { APIError, middleware } from "encore.dev/api";
import type { APICallMeta } from "encore.dev";
import log from "encore.dev/log";
import { Service } from "encore.dev/service";
import { checkResponses } from "./contract";
import { probeDatabase, requireDatabase, unavailable } from "./health";

// Encore sends an unexpected error's own text (e.g. a database error) in the
// response's `internal_message`. Replace such errors so no internals leak,
// after logging the original for whoever runs the app.
// If the database is down, say so at once (503) without starting any work;
// an unexpected error while it goes down is reported the same way.
const hideInternals = middleware(async (req, next) => {
  // The readiness check answers for itself.
  if ((req.requestMeta as APICallMeta).api.endpoint !== "ready") await requireDatabase();
  try {
    return await next(req);
  } catch (err) {
    if (err instanceof APIError) throw err;
    log.error(err, "unexpected error");
    if (!(await probeDatabase({ fresh: true }))) throw unavailable();
    throw APIError.internal("the request could not be completed");
  }
});

// hideInternals runs first, so it wraps the contract check; the check's own
// APIError passes through unchanged.
export default new Service("todo", { middlewares: [hideInternals, checkResponses] });
