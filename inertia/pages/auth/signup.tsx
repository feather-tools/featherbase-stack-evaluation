import Page from '~/components/page'
import AuthLayout from '~/layouts/auth'
import { Link } from '@adonisjs/inertia/react'
import AccountForm from '~/components/account_form'

export default function Signup() {
  return (
    <Page title="Sign up" hideTitle>
      <h1 className="auth__title">Create your account</h1>
      <p className="auth__sub">An email and a password is all it takes.</p>

      <AccountForm
        route="new_account.store"
        submitLabel="Sign up"
        passwordAutoComplete="new-password"
      />

      <p className="auth__foot">
        Already have an account?{' '}
        <Link route="session.create" className="il">
          Sign in
        </Link>
      </p>
    </Page>
  )
}

Signup.layout = [AuthLayout]
