import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    // Mantém os mesmos caminhos /api/* usados na Vercel durante o desenvolvimento local.
    proxy: {
      '/api': {
        target: 'https://smart40-auth-gateway.onrender.com',
        changeOrigin: true,
        secure: true,
      },
    },
  },
})
