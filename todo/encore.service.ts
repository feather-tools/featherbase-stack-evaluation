import { APIError, middleware } from "encore.dev/api";
import { Service } from "encore.dev/service";

// Encore sends an unexpected error's own text (e.g. a database error) in the
// response's `internal_message`. Replace such errors so no internals leak.
const hideInternals = middleware(async (req, next) => {
  try {
    return await next(req);
  } catch (err) {
    if (err instanceof APIError) throw err;
    throw APIError.internal("the request could not be completed");
  }
});

export default new Service("todo", { middlewares: [hideInternals] });
