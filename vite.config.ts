import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Loaded only when a PDF is made. Prepared at the start, or the first PDF would reload the page.
  optimizeDeps: { include: ['jspdf'] },
  plugins: [react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
})
