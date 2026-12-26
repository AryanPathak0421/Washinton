import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // On the panel's site, under /staff. The build goes into the panel's own.
  base: '/staff/',
  build: { outDir: '../dist/staff', emptyOutDir: true },
  // One .env.local in the main folder serves all four.
  envDir: '..',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)), '@shared': fileURLToPath(new URL('../shared', import.meta.url)) } },
})
