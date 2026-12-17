import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` makes the installable PWA in dist/.
// `npm run build:single` makes one self-contained HTML file in dist-single/ for quick previews.
export default defineConfig(({ mode }) => {
  if (mode === 'single') {
    return { plugins: [viteSingleFile()], build: { outDir: 'dist-single', target: 'es2022', assetsInlineLimit: 100_000_000 }, define: { 'import.meta.env.VITE_SINGLEFILE': '"1"' } };
  }
  return {
    base: './',
    build: { target: 'es2022' },
    plugins: [
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
        manifest: {
          name: 'Second Spring',
          short_name: 'Second Spring',
          description: 'Land on a dead planet and bring it back to life.',
          display: 'fullscreen',
          orientation: 'landscape',
          background_color: '#0b0b1a',
          theme_color: '#0b0b1a',
          start_url: './',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2,glb}'] },
      }),
    ],
  };
});
