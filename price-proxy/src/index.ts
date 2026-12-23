import { handleWorkerRequest, type Env } from './app'

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleWorkerRequest(request, env)
  },
} satisfies ExportedHandler<Env>
