import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// In dev, `npm run dev:server` runs the stats API on :8787; Vite forwards /api to it.
const api = { '/api': 'http://127.0.0.1:8787' }

export default defineConfig({
  plugins: [
    tailwindcss(),
  ],
  server: { proxy: api },
  preview: { proxy: api },
})
