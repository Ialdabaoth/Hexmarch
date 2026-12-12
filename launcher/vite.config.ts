import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';

// ⬢ Hexmarch, the apps' front page (Heph 2026-12-11: "Hexmarch is your table"). launcher.py copies dist/ to the
// site's root and fills in the names and versions. Relative base, so the build works wherever the site lives.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

export default defineConfig({
  base: './',
  server: { fs: { allow: ['.', '../engine', '../modules'] } },
  define: { __HEXMARCH_VERSION__: JSON.stringify(read('./VERSION').trim()) },
  plugins: [svelte()],
  test: { include: ['src/**/*.test.ts'] }
});
