import { Head } from '@inertiajs/react'
import AuthLayout from '~/layouts/auth'
import { Link } from '@adonisjs/inertia/react'
import AccountForm from '~/components/account_form'

export default function Login() {
  return (
    <>
      <Head title="Sign in" />
      <h1 className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">
        Sign in
      </h1>
      <p className="mb-5 text-sm text-muted-foreground">Sign in to see your tasks.</p>

      <AccountForm
        route="session.store"
        submitLabel="Sign in"
        passwordAutoComplete="current-password"
      />

      <p className="mt-5 text-sm text-muted-foreground">
        New here?{' '}
        <Link route="new_account.create" className="font-medium text-foreground underline">
          Create an account
        </Link>
      </p>
    </>
  )
}

Login.layout = [AuthLayout]
