import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const baseEnv = loadEnv(mode, '.', '');
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeManifestIcons: false,
        workbox: {
          cleanupOutdatedCaches: true,
          importScripts: ['/sw-cache-cleanup-v1.js'],
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,woff2}', 'landcros-logo-v1.svg'],
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/(?:api|v1|supabase)(?:\/|$)/],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/(?:app\.dash5\.id|dash5\.my\.id)\/unit-models\/[a-z0-9-]+\.webp$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'unit-photos-v1',
                expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 60 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              urlPattern: /^https:\/\/[^/]+\/(rest|auth|storage|realtime)\/v1\//i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/[^/]+\/(?:api|v1|supabase)(?:\/|$)/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/dash5\.my\.id\/(?!api\/|v1\/|rest\/|auth\/|storage\/|realtime\/).*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'app-shell',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 7 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        manifest: {
          name: 'Hexindo Technical Assistant',
          short_name: 'Hexindo',
          description: 'AI-powered heavy equipment troubleshooting assistant for field technicians',
          lang: 'id',
          theme_color: '#0B0B0D',
          background_color: '#0B0B0D',
          display: 'standalone',
          start_url: '/',
          orientation: 'any',
          categories: ['productivity', 'utilities'],
          icons: [
            { src: '/icon-hesa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icon-hesa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icon-hesa-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ],

    define: {
      'import.meta.env.VITE_LIVE_VOICE_ENABLED': JSON.stringify(baseEnv.VITE_LIVE_VOICE_ENABLED ?? (mode === 'production' ? 'true' : 'false')),
      'import.meta.env.VITE_LIVE_BACKEND_URL': JSON.stringify(baseEnv.VITE_LIVE_BACKEND_URL ?? (mode === 'production' ? 'https://dash5-vertexai-proxy-139100435287.asia-southeast1.run.app' : '')),
    },

    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        '@supabase/realtime-js': path.resolve(__dirname, 'src/lib/supabaseRingan.ts'),
        '@supabase/functions-js': path.resolve(__dirname, 'src/lib/supabaseRingan.ts'),
      },
    },

    server: {
      proxy: {
        '/api': {
          target: baseEnv.DEV_API_TARGET,
          changeOrigin: true,
          ws: true,
          rewrite: p => p.replace(/^\/api/, ''),
        },
      },
    },

    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('/node_modules/')) return;
            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react-core';
            if (/\/node_modules\/(react-markdown|remark-gfm|rehype-sanitize)\//.test(id)) return 'markdown';
            if (id.includes('/node_modules/motion')) return 'motion';
            if (id.includes('/node_modules/@supabase/')) return 'supabase';
          },
        },
      },
    },
  };
});
