import { client } from '~/client'
import { router } from '@inertiajs/react'
import { type FormEvent, useState } from 'react'
import { describe, fieldErrors } from '~/lib/api_errors'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { Button } from '~/components/ui/button'

type Props = {
  /** The JSON API route the form calls. */
  route: 'new_account.store' | 'session.store'
  /** The submit button's name: "Sign up" or "Sign in". */
  submitLabel: string
  passwordAutoComplete: 'new-password' | 'current-password'
}

const FIELDS = ['email', 'password'] as const

/**
 * Email and password, sent to the accounts API. On success the person lands
 * on the list. Errors about one field sit under that field; others (wrong
 * email or password, no connection) above the button.
 *
 * Every error is one alert, so a screen reader announces it once, and a
 * field's error is tied to that field (aria-describedby). Each submit
 * clears the previous errors first, so the same error after another try is
 * announced again. After a field error, focus moves to the first field
 * with one, so it can be corrected straight away (change 05).
 */
export default function AccountForm({ route, submitLabel, passwordAutoComplete }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending) return

    setSending(true)
    setErrors({})
    setFormError(null)
    try {
      await client.request(route, { body: { email, password } })
      router.visit('/')
    } catch (failure) {
      const byField = fieldErrors(failure)
      setErrors(byField)
      setFormError(Object.keys(byField).length ? null : describe(failure))
      setSending(false)
      const first = FIELDS.find((field) => byField[field])
      if (first) document.getElementById(first)?.focus()
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      <Field
        id="email"
        label="Email"
        type="email"
        autoComplete="username"
        value={email}
        error={errors.email}
        onChange={(value) => {
          setEmail(value)
          setErrors(({ email: _, ...rest }) => rest)
          setFormError(null)
        }}
      />
      <Field
        id="password"
        label="Password"
        type="password"
        autoComplete={passwordAutoComplete}
        value={password}
        error={errors.password}
        onChange={(value) => {
          setPassword(value)
          setErrors(({ password: _, ...rest }) => rest)
          setFormError(null)
        }}
      />

      {formError && (
        <p className="text-sm text-destructive" role="alert">
          {formError}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={sending}>
        {submitLabel}
      </Button>
    </form>
  )
}

function Field(props: {
  id: string
  label: string
  type: string
  autoComplete: string
  value: string
  error?: string
  onChange: (value: string) => void
}) {
  const errorId = `${props.id}-error`
  return (
    <div className="space-y-1.5">
      <Label htmlFor={props.id}>{props.label}</Label>
      <Input
        id={props.id}
        name={props.id}
        type={props.type}
        autoComplete={props.autoComplete}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        aria-invalid={props.error ? 'true' : 'false'}
        aria-describedby={props.error ? errorId : undefined}
      />
      {props.error && (
        <span className="block text-sm text-destructive" id={errorId} role="alert">
          {props.error}
        </span>
      )}
    </div>
  )
}
