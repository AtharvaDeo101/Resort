import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Loaded only when a PDF is made or the 3D view opens. Prepared at the start, or the first time would reload the page.
  optimizeDeps: {
    include: ['jspdf', 'three', ...['controls/OrbitControls', 'environments/RoomEnvironment', 'geometries/RoundedBoxGeometry', 'utils/BufferGeometryUtils'].map((f) => `three/addons/${f}.js`)],
  },
  plugins: [react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
})
