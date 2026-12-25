import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const server = 'http://127.0.0.1:' + (process.env.API_PORT ?? 8787)
// While developing, Vite serves the page and passes everything else to the Bun server.
const proxy = { '^/(api|mcp)(/|$)': server, '^/d/.+\\.txt': server }

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: Number(process.env.PORT) || 5173, proxy },
})
