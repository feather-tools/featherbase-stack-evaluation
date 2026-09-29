# Framework usage

For each capability the application needs: **native** (the Encore.ts or
official ecosystem facility used) or **custom** (and why).

| Capability | Native / custom | How |
| --- | --- | --- |
| Project scaffold | native | `encore app create --example=ts/react-starter` (Encore + React + Vite + Tailwind) |
| HTTP endpoints | native | `api()` from `encore.dev/api` in `todo/todo.ts` |
| Request parsing and type checks | native | Encore checks request bodies and path parameters against the TypeScript request types at runtime |
| Title trimming and blank check | custom | Encore's validators (`encore.dev/validate`) can reject a value but can't transform it, and the rule trims before checking. `cleanTitle` in `todo/todo.ts` throws `APIError.invalidArgument` |
| Error responses | native | `APIError` (`invalidArgument`, `notFound`, `internal`) and Encore's standard error JSON |
| Hiding internal error text | native facility, custom rule | Encore sends an unexpected error's own text in `internal_message`. A service middleware (`middleware()` in `todo/encore.service.ts`) replaces such errors with `APIError.internal` and a fixed message |
| Database | native | `SQLDatabase` from `encore.dev/storage/sqldb`. Encore provisions local Postgres in Docker |
| Schema migrations | native | Numbered `todo/migrations/*.up.sql`, applied by `encore run` and `encore test`, tracked by Encore |
| Browser API client | native | `encore gen client` (`npm run gen`) writes the typed `src/lib/client.ts` |
| Serving the UI | native | `api.static` in `web/web.ts` serves the Vite build from `web/dist` |
| UI | native (ecosystem) | React + Vite + Tailwind from the starter; component state with `useState` |
| Server tests | native | `encore test` runs Vitest with a throwaway test database |
| Browser tests | official ecosystem | Playwright (`e2e/`) against `encore run --namespace e2e`, so tests get their own databases |
| Server start/stop in browser tests | custom | Playwright's `webServer` can't restart the server mid-run, and "Come back later" needs a restart. `e2e/server.ts` starts and stops `encore run` itself |
