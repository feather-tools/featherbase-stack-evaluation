import { useState, type ReactNode } from 'react'
import { client } from '~/client'
import { Button } from '~/components/ui/button'
import { messageOf } from '~/components/import/use_import_review'

/**
 * A button that posts one action (Run again, Restore) and, when the server
 * refuses, shows its sentence beside the button (H13). An Inertia <Form>
 * would hand the refusal's JSON to Inertia's error overlay instead.
 */
export function RequestButton({
  route,
  id,
  onDone,
  children,
  variant,
  size,
}: {
  route: string
  id: number
  onDone: () => void
  children: ReactNode
  variant?: 'default' | 'outline'
  size?: 'default' | 'sm'
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function send() {
    setBusy(true)
    setError(null)
    try {
      await client.request(route as any, { params: { id } } as any)
      onDone()
    } catch (failure) {
      setError((await messageOf(failure)) ?? 'That didn’t work. Try again.')
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-1">
      <Button type="button" variant={variant} size={size} disabled={busy} onClick={send}>
        {children}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
