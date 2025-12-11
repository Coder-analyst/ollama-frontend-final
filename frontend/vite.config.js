import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// import basicSsl from '@vitejs/plugin-basic-ssl'; // Disabled for Vercel - Vercel provides SSL automatically

export default defineConfig({
  plugins: [react()], // basicSsl() removed for Vercel deployment
  server: {
    port: 3000,
    host: '0.0.0.0', // Allow network access
    proxy: {
      '/api': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false
      }
    }
  }
});
