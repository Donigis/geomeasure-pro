import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Caminhos relativos: o mesmo resultado serve no GitHub Pages (/repositorio/) e no programa instalado
  base: './',
  // Porta fixa: os projetos salvos pertencem ao endereço, e mudar a porta os esconderia
  server: { port: 5173, strictPort: true },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        lang: 'pt-BR',
        name: 'GeoMeasure Pro — Medição de Terrenos',
        short_name: 'GeoMeasure',
        description: 'Medição de áreas, distâncias, UTM SIRGAS 2000 e locação em campo',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        orientation: 'any',
        icons: [
          {
            src: 'favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['sw-local.js'],
        // Áreas do mapa já visitadas continuam visíveis sem internet, no campo
        runtimeCaching: [
          {
            urlPattern:
              /^https:\/\/(server\.arcgisonline\.com\/ArcGIS\/rest\/services|tile\.openstreetmap\.org)\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'mapas',
              expiration: { maxEntries: 3000, maxAgeSeconds: 30 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
});
