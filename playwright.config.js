// Playwright e2e config (design doc, Test strategy §9): headless Chromium against
// tools/serve.mjs. In compose (`docker compose run --rm e2e`) BASE_URL points at the serve
// service; locally the config starts the server itself.
import { defineConfig, devices } from '@playwright/test';

const external = process.env['BASE_URL'];
const baseURL = external ?? 'http://127.0.0.1:8123';
// Software GL so WebGL works on CI runners and machines without a GPU.
const launchOptions = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  reporter: 'list',
  use: { baseURL },
  projects: [
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: false, launchOptions } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
  ],
  ...(external ? {} : {
    webServer: { command: 'node tools/serve.mjs', url: baseURL, env: { PORT: '8123' }, reuseExistingServer: false },
  }),
});
