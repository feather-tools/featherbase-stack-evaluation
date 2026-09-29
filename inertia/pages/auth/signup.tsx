import { Head } from '@inertiajs/react'
import AuthLayout from '~/layouts/auth'
import { Link } from '@adonisjs/inertia/react'
import AccountForm from '~/components/account_form'

export default function Signup() {
  return (
    <>
      <Head title="Sign up" />
      <h1 className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">
        Create your account
      </h1>
      <p className="mb-5 text-sm text-muted-foreground">An email and a password is all it takes.</p>

      <AccountForm
        route="new_account.store"
        submitLabel="Sign up"
        passwordAutoComplete="new-password"
      />

      <p className="mt-5 text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link route="session.create" className="font-medium text-foreground underline">
          Sign in
        </Link>
      </p>
    </>
  )
}

Signup.layout = [AuthLayout]
