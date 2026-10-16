import AppLayout from '~/layouts/app'

export default function ServerError() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-muted-foreground">
        The server couldn&apos;t finish that. Try again in a moment.
      </p>
    </div>
  )
}

ServerError.layout = [AppLayout]
