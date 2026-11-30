import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // En développement, le WebSocket est redirigé vers le serveur Node (npm start, port 3000)
  server: { proxy: { '/ws': { target: 'ws://localhost:3000', ws: true } } },
})
