// Playwright config: e2e/*.spec.js against tools/serve.mjs. `docker compose run --rm e2e`
// sets BASE_URL to the serve service; locally the config starts the server itself.
import { defineConfig } from '@playwright/test';

const baseURL = process.env['BASE_URL'] ?? 'http://127.0.0.1:8000';

export default defineConfig({
  testDir: './e2e',
  use: { baseURL, launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
  ...(process.env['BASE_URL'] ? {} : { webServer: { command: 'node tools/serve.mjs', url: baseURL, reuseExistingServer: true } }),
});
