import AuthLayout from '~/layouts/auth'
import { Form } from '@adonisjs/inertia/react'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'

export default function Login() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Featherbase</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">Sign in to continue.</p>

      <Form route="session.store">
        {({ errors, processing }) => (
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                aria-invalid={errors.email ? 'true' : 'false'}
              />
              {errors.email && <p className="text-sm text-destructive">{errors.email}</p>}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                aria-invalid={errors.password ? 'true' : 'false'}
              />
              {errors.password && <p className="text-sm text-destructive">{errors.password}</p>}
            </div>
            <Button type="submit" disabled={processing}>
              {processing ? 'One moment…' : 'Sign in'}
            </Button>
          </div>
        )}
      </Form>
    </>
  )
}

Login.layout = [AuthLayout]
