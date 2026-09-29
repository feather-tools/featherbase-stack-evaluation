import MarketingLayout from '~/layouts/marketing'

/**
 * A page asked for while the database is unavailable (change 04, "An
 * unavailable database is never hidden"): it says so plainly, instead of a
 * generic error, and "Try again" loads the same page again. Nothing is
 * lost by trying again; the app reconnects by itself once the database is
 * back.
 */
export default function DatabaseUnavailable({ retryUrl }: { retryUrl: string }) {
  return (
    <div className="home">
      <article className="prose-card">
        <div className="pc-top">
          <span className="pc-status mono tag" style={{ color: '#c0392b' }}>
            <span className="dot" /> 503
          </span>
        </div>
        <h1 className="pc-lead">
          <span>The database is unavailable.</span>
          <em>This page can&apos;t be shown until it is back.</em>
        </h1>
        <p className="pc-para">Nothing you saved before is lost. Try again in a moment.</p>
        <p className="pc-para">
          <a className="btn btn--primary" href={retryUrl}>
            Try again
          </a>
        </p>
      </article>
    </div>
  )
}

DatabaseUnavailable.layout = [MarketingLayout]
