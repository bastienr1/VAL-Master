import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { GET as henrik } from './api/henrik.ts'

/** Serves the Vercel Function `api/henrik.ts` from `npm run dev` and `npm run preview`. */
function henrikApi(): Plugin {
  const handle: Connect.NextHandleFunction = async (req, res, next) => {
    try {
      const answer = await henrik(
        new Request(new URL(req.originalUrl ?? '/', 'http://localhost'), {
          headers: { authorization: req.headers.authorization ?? '' },
        }),
      )
      res.writeHead(answer.status, Object.fromEntries(answer.headers))
      res.end(Buffer.from(await answer.arrayBuffer()))
    } catch (err) {
      next(err)
    }
  }
  return {
    name: 'henrik-api',
    configureServer: server => void server.middlewares.use('/api/henrik', handle),
    configurePreviewServer: server => void server.middlewares.use('/api/henrik', handle),
  }
}

export default defineConfig(({ mode }) => {
  // The function reads process.env, as it does on Vercel; only what it needs is copied, and nothing reaches the bundle.
  const env = loadEnv(mode, process.cwd(), '')
  for (const name of ['HENRIK_API_KEY', 'VITE_HENRIK_API_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']) {
    if (env[name]) process.env[name] ??= env[name]
  }
  return { plugins: [react(), tailwindcss(), henrikApi()] }
})
