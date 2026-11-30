import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const API = process.env.API_URL || 'http://127.0.0.1:8080';
const devProxy = {
  target: API,
  changeOrigin: true,
  configure: (proxy) => proxy.on('proxyReq', (request) => {
    if (request.getHeader('origin')) request.setHeader('origin', new URL(API).origin);
  })
};

export default defineConfig({
  // Shown in the page header, so the version only needs changing in package.json.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    // During `npm run dev`, send API calls to a locally running `node server.mjs`.
    // The server refuses writes whose Origin isn't its own host, so the proxied
    // request carries the server's origin instead of the dev server's.
    proxy: { '/api': devProxy, '/health': devProxy }
  }
});
