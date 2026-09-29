import type { HttpContext } from '@adonisjs/core/http'
import { openApiDocument } from '#contract/openapi'

export default class ApiDocsController {
  /**
   * GET /api/openapi.json: the API's contract as an OpenAPI 3.1 document.
   */
  async show({ response }: HttpContext) {
    return response.json(openApiDocument())
  }
}
