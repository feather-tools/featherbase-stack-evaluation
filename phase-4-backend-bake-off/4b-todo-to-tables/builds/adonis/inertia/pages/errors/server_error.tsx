import MarketingLayout from '~/layouts/marketing'
export default function ServerError() {
  return (
    <article className="rounded-xl border bg-card p-8 shadow-sm">
      <p className="mb-3 font-mono text-xs text-muted-foreground">500</p>
      <h1 className="mb-3 text-2xl font-semibold tracking-tight">
        <span className="block">Something broke.</span>
        <span className="block text-base font-normal text-muted-foreground">
          The server hit an unexpected error.
        </span>
      </h1>
      <p className="text-sm text-muted-foreground">Try again in a moment.</p>
    </article>
  )
}

ServerError.layout = [MarketingLayout]
