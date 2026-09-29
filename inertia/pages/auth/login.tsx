import Page from '~/components/page'
import AuthLayout from '~/layouts/auth'
import { Link } from '@adonisjs/inertia/react'
import AccountForm from '~/components/account_form'

export default function Login() {
  return (
    <Page title="Sign in" hideTitle>
      <h1 className="auth__title">Sign in</h1>
      <p className="auth__sub">Sign in to see the shared todo list.</p>

      <AccountForm
        route="session.store"
        submitLabel="Sign in"
        passwordAutoComplete="current-password"
      />

      <p className="auth__foot">
        New here?{' '}
        <Link route="new_account.create" className="il">
          Create an account
        </Link>
      </p>
    </Page>
  )
}

Login.layout = [AuthLayout]
