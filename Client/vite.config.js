import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const ccTarget = process.env.VITE_CC_SERVER_URL || 'http://localhost:5200';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: ['react', 'react-dom', 'react-router-dom', 'axios', 'lucide-react', 'socket.io-client']
  },
  server: {
    port: 5173,
    proxy: {
      '/campusconnect/api': {
        target: ccTarget,
        changeOrigin: true,
        headers: { 'x-cc-proxy-prefix': '/campusconnect' },
        rewrite: (path) => path.replace(/^\/campusconnect\/api/, '/api')
      },
      '/campusconnect/socket.io': {
        target: ccTarget,
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/campusconnect\/socket\.io/, '/socket.io')
      }
    }
  }
});
