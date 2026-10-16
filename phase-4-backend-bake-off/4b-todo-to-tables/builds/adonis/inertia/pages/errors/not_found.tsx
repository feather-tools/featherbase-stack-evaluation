import MarketingLayout from '~/layouts/marketing'
export default function NotFound() {
  return (
    <article className="rounded-xl border bg-card p-8 shadow-sm">
      <p className="mb-3 font-mono text-xs text-muted-foreground">404</p>
      <h1 className="mb-3 text-2xl font-semibold tracking-tight">
        <span className="block">Not found.</span>
        <span className="block text-base font-normal text-muted-foreground">
          That page doesn&apos;t exist.
        </span>
      </h1>
      <p className="text-sm text-muted-foreground">Check the address, or go back to your tasks.</p>
    </article>
  )
}

NotFound.layout = [MarketingLayout]
