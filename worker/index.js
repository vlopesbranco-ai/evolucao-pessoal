// Worker do Evolução Pessoal: serve o app (assets) e o conector do Claude (MCP em /mcp).
import { atender } from './mcp.js'

export default {
  async fetch(request, env) {
    const p = new URL(request.url).pathname
    if (p === '/mcp' || p.startsWith('/oauth/') || p.startsWith('/.well-known/oauth') || p.startsWith('/.well-known/openid')) {
      const r = await atender(env, request)
      if (r) return r
    }
    return env.ASSETS.fetch(request)
  },
}
