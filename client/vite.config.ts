import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    exclude: ['e2e/**', 'node_modules/**'],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');

          if (normalizedId.includes('/src/pages/')) {
            const pageName = normalizedId.split('/').pop()?.replace(/\.[^.]+$/, '');
            return pageName ? `page-${pageName}` : undefined;
          }

          if (normalizedId.includes('/src/components/')) {
            const componentArea = normalizedId.split('/src/components/')[1]?.split('/')[0];
            return `components-${componentArea || 'shared'}`;
          }

          if (!normalizedId.includes('/node_modules/')) return undefined;
          if (
            normalizedId.includes('/node_modules/recharts/')
            || normalizedId.includes('/node_modules/d3-')
            || normalizedId.includes('/node_modules/victory-vendor/')
          ) {
            return 'charts';
          }
          if (
            normalizedId.includes('/node_modules/jspdf/')
            || normalizedId.includes('/node_modules/html2canvas/')
            || normalizedId.includes('/node_modules/canvg/')
            || normalizedId.includes('/node_modules/dompurify/')
          ) {
            return 'documents';
          }
          if (
            normalizedId.includes('/node_modules/framer-motion/')
            || normalizedId.includes('/node_modules/motion-dom/')
            || normalizedId.includes('/node_modules/motion-utils/')
          ) {
            return 'motion';
          }
          if (
            normalizedId.includes('/node_modules/axios/')
            || normalizedId.includes('/node_modules/follow-redirects/')
            || normalizedId.includes('/node_modules/proxy-from-env/')
            || normalizedId.includes('/node_modules/socket.io-client/')
            || normalizedId.includes('/node_modules/engine.io-client/')
            || normalizedId.includes('/node_modules/engine.io-parser/')
            || normalizedId.includes('/node_modules/socket.io-parser/')
            || normalizedId.includes('/node_modules/@socket.io/component-emitter/')
          ) {
            return 'network';
          }
          return 'vendor';
        },
      },
    },
  },
});
