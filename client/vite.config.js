import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/setupTests.js',
  },
  server: {
    proxy: {
      '/socket.io': {
        target: process.env.SOCKET_PROXY_TARGET || 'http://localhost:3001',
        ws: true,
      },
    },
  },
});
