import { defineConfig } from 'vite'

// Relative addresses, because the portal serves the game under /nope-rope/
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  server: { port: 5200, proxy: { '/ws': { target: 'ws://127.0.0.1:7480', ws: true } } },
})
