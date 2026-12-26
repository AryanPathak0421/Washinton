import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createServer, defineConfig, type Plugin } from 'vite'

/** The apps for customers (/user), riders (/rider) and store and production staff (/staff), so that one command runs all of them. A build puts them in dist/user, dist/rider and dist/staff. */
const phoneApp = (path: string, folder: string, hmrPort: number): Plugin => ({
  name: folder, apply: (_, { command, isPreview }) => command === 'serve' && !isPreview,
  async configureServer(server) {
    const root = fileURLToPath(new URL(`./${folder}`, import.meta.url)), app = await createServer({ root, configFile: `${root}/vite.config.ts`, server: { middlewareMode: true, hmr: { port: hmrPort } } }), mine = new RegExp(`^/${path}(?=[/?]|$)`)
    server.middlewares.use((req, res, next) => (mine.test(req.url ?? '') ? app.middlewares(req, res, next) : next()))
    server.httpServer?.once('close', () => { void app.close() })
  },
})
export default defineConfig({
  plugins: [react(), tailwindcss(), phoneApp('user', 'customer-app', 24678), phoneApp('rider', 'rider-app', 24679), phoneApp('staff', 'staff-app', 24680)],
  // The backend runs on its own port. Through this, the browser sees one address.
  server: { proxy: { '/api': 'http://127.0.0.1:4000' } },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)), '@shared': fileURLToPath(new URL('./shared', import.meta.url)) } },
})
