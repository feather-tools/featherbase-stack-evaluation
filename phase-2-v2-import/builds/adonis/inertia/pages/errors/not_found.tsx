import AppLayout from '~/layouts/app'

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="mt-2 text-muted-foreground">
        That page doesn&apos;t exist, or you can&apos;t see it.
      </p>
    </div>
  )
}

NotFound.layout = [AppLayout]
