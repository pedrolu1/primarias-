import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';

// jsPDF carrega estas bibliotecas só para PDF a partir de HTML ou SVG, que o
// app não faz: ficam de fora do build (cerca de 380 KB a menos na publicação)
const sem = (nome) => ({ find: new RegExp(`^${nome}$`), replacement: fileURLToPath(new URL('./src/lib/vazio/index.js', import.meta.url)) });

export default defineConfig({
  base: './',
  resolve: { alias: [sem('html2canvas'), sem('dompurify'), sem('canvg')] },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 800
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: './',
        name: 'REFRAMAX Primárias',
        short_name: 'Primárias',
        lang: 'pt-BR',
        description: 'Lançamento e acompanhamento da substituição das válvulas primárias dos fornos da coqueria.',
        theme_color: '#0c111d',
        background_color: '#0c111d',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icons/icon-180.png', sizes: '180x180', type: 'image/png' },
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,ico,woff2}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024
      }
    })
  ]
});
