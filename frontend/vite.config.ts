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
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-charts': ['recharts'],
          'vendor-maps': ['leaflet', 'react-leaflet'],
          'vendor-icons': ['lucide-react'],
          'vendor-motion': ['framer-motion'],
          'vendor-export': ['exceljs', 'jspdf', 'jspdf-autotable'],
          'vendor-three': ['three'],
          'vendor-ui': ['sweetalert2', 'zustand', 'axios'],
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 4001,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
      '/rh': {
        target: 'http://127.0.0.1:4105',
        changeOrigin: true,
      },
      '/ws/rh-tunnel': {
        target: 'http://127.0.0.1:4105',
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
