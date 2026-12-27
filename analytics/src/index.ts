import type { Env } from './env.ts'
import { hasGitHub, hasGoogle, isDeveloper, personOf, signIn } from './sign-in.ts'
import { sendStats, sendValues } from './stats.ts'

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/auth/')) return signIn(request, url, env)
    if (request.method !== 'GET') return new Response(null, { status: 405 })

    const person = await personOf(request, env)
    const isAllowed = !!person && isDeveloper(person, env)
    if (url.pathname === '/api/me') {
      const me = person && { id: person.id, name: person.name }
      return Response.json({ person: me, isAllowed, hasGoogle: hasGoogle(env), hasGitHub: hasGitHub(env) }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (!isAllowed) return new Response(null, { status: person ? 403 : 401, headers: { 'Cache-Control': 'no-store' } })
    if (url.pathname === '/api/stats') return sendStats(url, env)
    if (url.pathname === '/api/values') return sendValues(env)
    return new Response(null, { status: 404 })
  },
} satisfies ExportedHandler<Env>
