import fs from 'node:fs';

const packages = [
  'svelte',
  '@sveltejs/kit',
  '@sveltejs/adapter-static',
  '@sveltejs/vite-plugin-svelte',
  'vite',
  'vitest',
  'typescript',
  'bun-plugin-svelte',
  '@testing-library/svelte',
  'jsdom',
  'happy-dom'
];

const out = {};
for (const name of packages) {
  try {
    out[name] = JSON.parse(fs.readFileSync(`node_modules/${name}/package.json`, 'utf8')).version;
  } catch {
    out[name] = null;
  }
}
console.log(`PKGS\t${JSON.stringify(out)}`);
