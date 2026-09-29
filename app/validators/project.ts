import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { title, titleMessages } from '#validators/title'

const messages = new SimpleMessagesProvider(titleMessages)

/**
 * Creating or renaming a project: its title follows the same rules as a
 * todo's.
 */
export const projectValidator = vine.create({
  title: title(),
})
projectValidator.messagesProvider = messages
