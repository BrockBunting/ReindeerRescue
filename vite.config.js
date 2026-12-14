import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // debug/prototype code (F3 overlay, ?debug&lvl=/test=, window.__rr, test levels) exists only in dev and in `npm run build:qa` (VITE_QA=1)
  define: { 'import.meta.env.VITE_QA': JSON.stringify(process.env.VITE_QA === '1' ? '1' : '') },
  server: {
    port: 3000,
    open: false
  },
  preview: { port: 4173 },
  // relative base => the build works from any sub-path (GitHub Pages, itch.io, S3, ...)
  base: './',
  build: {
    chunkSizeWarningLimit: 1500, // Phaser alone is ~1.2MB minified; it is split into its own lazy chunk
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/phaser')) return 'phaser'
          if (id.includes('node_modules/react')) return 'react'
        }
      }
    }
  }
})
