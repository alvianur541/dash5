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
        workbox: {
          cleanupOutdatedCaches: true,
          importScripts: ['/sw-cache-cleanup-v1.js'],
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,woff2}', 'unit-families/*.webp', 'unit-models/*.webp', 'hexindo-*-3d-*-v2.webp'],
          globIgnores: ['assets/machine-viewer-*.js'],
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/(?:api|v1|supabase)(?:\/|$)/],
          runtimeCaching: [
            {
              urlPattern: ({ sameOrigin, url }) => sameOrigin && /^\/assets\/(?:machine-viewer-[\w-]+\.js|zx200-[\w-]+\.glb)$/.test(url.pathname),
              handler: 'CacheFirst',
              options: { cacheName: 'unit-viewer', expiration: { maxEntries: 4 } },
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
          theme_color: '#1A1915',
          background_color: '#1A1915',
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
            if (id.includes('/node_modules/@google/model-viewer/')) return 'machine-viewer';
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
