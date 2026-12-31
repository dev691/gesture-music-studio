import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Injects hashed Vite bundle assets and a build version into dist/sw.js
 * so the PWA precaches its JS/CSS bundles on first install for offline use.
 */
function injectServiceWorkerPrecache(): Plugin {
  return {
    name: 'inject-sw-precache',
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      const swPath = resolve(distDir, 'sw.js');
      const assetsDir = resolve(distDir, 'assets');
      if (!existsSync(swPath)) return;

      const bundleAssets = existsSync(assetsDir)
        ? readdirSync(assetsDir)
            .filter((name) => /\.(?:js|css|woff2?|svg|png)$/i.test(name))
            .map((name) => `./assets/${name}`)
        : [];

      const buildVersion = `v-${Date.now().toString(36)}`;
      let swSource = readFileSync(swPath, 'utf8');
      swSource = swSource
        .replace('__BUILD_VERSION__', buildVersion)
        .replace('/*__VITE_PRECACHE_ASSETS__*/[]', JSON.stringify(bundleAssets));
      writeFileSync(swPath, swSource, 'utf8');
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [injectServiceWorkerPrecache()],
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    sourcemap: false
  },
  server: {
    host: '0.0.0.0',
    port: 5173
  }
});
