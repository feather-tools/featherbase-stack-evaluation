import { configApp } from '@adonisjs/eslint-config'
import { react } from '@adonisjs/eslint-config/react'

export default configApp(...react, {
  /**
   * Written by Lucid after every migration ("DO NOT EDIT"); formatting it
   * would make each migration rewrite a committed file.
   */
  ignores: ['database/schema.ts', 'inertia/components/ui/**'],
})
