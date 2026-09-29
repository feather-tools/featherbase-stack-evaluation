import vine, { SimpleMessagesProvider } from '@vinejs/vine'

export const EMAIL_TAKEN = 'That email is already taken'

/**
 * An account is an email and a password. Emails are trimmed and compared
 * without case, so "Sam@Example.com" and "sam@example.com" are one account.
 */
const email = () => vine.string().trim().toLowerCase().email().maxLength(254)

const messages = new SimpleMessagesProvider({
  'email.required': 'Enter your email',
  'email.email': 'Enter a valid email address',
  'email.maxLength': 'That email is too long',
  'email.database.unique': EMAIL_TAKEN,
  'password.required': 'Enter a password',
  'password.minLength': 'Use at least {{ min }} characters',
  'password.maxLength': 'Use at most {{ max }} characters',
})

/**
 * Signing up. The password rules are the starter kit's (8 to 32 characters).
 */
export const signupValidator = vine.create({
  email: email().unique({ table: 'users', column: 'email' }),
  password: vine.string().minLength(8).maxLength(32),
})
signupValidator.messagesProvider = messages

/**
 * Signing in. Only the shape is checked here (an email that isn't one, e.g.
 * with a NUL character PostgreSQL can't compare, never reaches the
 * database); whether the pair is right is `User.verifyCredentials`.
 */
export const loginValidator = vine.create({
  email: email(),
  password: vine.string(),
})
loginValidator.messagesProvider = messages
