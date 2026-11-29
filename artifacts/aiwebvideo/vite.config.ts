import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import { BRAND } from '../api-server/src/lib/brand';

/** index.html carries %BRAND_NAME%-style placeholders so the product name, domain and colours come from the brand file. */
function brandHtml(): Plugin {
  const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || BRAND.siteUrl).replace(/\/$/, '');
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const values: Record<string, string> = {
    '%BRAND_NAME%': escape(BRAND.name),
    '%BRAND_DESCRIPTION%': escape(BRAND.description),
    '%SITE_URL%': siteUrl,
  };
  return {
    name: 'brand-html',
    transformIndexHtml(html) {
      return Object.entries(values).reduce((out, [token, value]) => out.split(token).join(value), html);
    },
  };
}

const rawPort = process.env.FRONTEND_PORT ?? '5173';

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base: basePath,
  // The production .env.local lives at the repository root, while this Vite
  // app lives under artifacts/aiwebvideo. Point Vite at the repo env directory
  // so Firebase's public VITE_/NEXT_PUBLIC_ values are available at build time.
  // Vite still exposes only the prefixes below; server-only secrets stay private.
  envDir: path.resolve(import.meta.dirname, '../..'),
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  plugins: [
    brandHtml(),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
