import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// En développement, /api est envoyé au serveur local (npm start, port 3000)
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } } },
})
