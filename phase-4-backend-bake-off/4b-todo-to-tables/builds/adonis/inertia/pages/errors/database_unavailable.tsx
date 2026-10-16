import MarketingLayout from '~/layouts/marketing'
import { buttonVariants } from '~/components/ui/button'

/**
 * A page asked for while the database is unavailable (change 04, "An
 * unavailable database is never hidden"): it says so plainly, instead of a
 * generic error, and "Try again" loads the same page again. Nothing is
 * lost by trying again; the app reconnects by itself once the database is
 * back.
 */
export default function DatabaseUnavailable({ retryUrl }: { retryUrl: string }) {
  return (
    <article className="rounded-xl border bg-card p-8 shadow-sm">
      <p className="mb-3 font-mono text-xs text-muted-foreground">503</p>
      <h1 className="mb-3 text-2xl font-semibold tracking-tight">
        <span className="block">The database is unavailable.</span>
        <span className="block text-base font-normal text-muted-foreground">
          This page can&apos;t be shown until it is back.
        </span>
      </h1>
      <p className="text-sm text-muted-foreground">
        Nothing you saved before is lost. Try again in a moment.
      </p>
      <p className="mt-5">
        <a className={buttonVariants()} href={retryUrl}>
          Try again
        </a>
      </p>
    </article>
  )
}

DatabaseUnavailable.layout = [MarketingLayout]
