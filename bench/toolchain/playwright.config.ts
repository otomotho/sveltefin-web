import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: false,
  reporter: [['line']],
  use: {
    baseURL: process.env.BENCH_URL ?? 'http://127.0.0.1:4174',
    headless: true
  }
});
