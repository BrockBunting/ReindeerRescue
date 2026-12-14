import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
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
