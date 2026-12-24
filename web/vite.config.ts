import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const server = { target: 'http://localhost:3000', changeOrigin: false }

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    fs: { allow: ['.', '../server/src/shared'] },
    proxy: {
      '/api': server,
      '/login': server,
      '/logout': server,
      '/setup': server,
      '/mcp': server,
    },
  },
  build: {
    outDir: 'dist',
  },
})
