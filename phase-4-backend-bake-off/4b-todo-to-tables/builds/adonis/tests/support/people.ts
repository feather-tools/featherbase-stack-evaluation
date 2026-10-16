import User from '#models/user'

export const PASSWORD = 'correct horse battery'

/**
 * An account for a test, stored the way sign-up stores it (hashed).
 */
export function makePerson(email = 'me@example.com') {
  return User.create({ email, password: PASSWORD })
}
