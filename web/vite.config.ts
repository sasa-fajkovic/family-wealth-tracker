import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    fs: { allow: ['.', '../server/src/shared'] },
    proxy: {
      '/api': 'http://localhost:3000',
      '/login': 'http://localhost:3000',
      '/logout': 'http://localhost:3000',
      '/mcp': 'http://localhost:3000',
    },
  },
  build: {
    outDir: 'dist',
  },
})
