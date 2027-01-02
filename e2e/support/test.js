// `test` and `expect` for every e2e spec: Playwright's, with each page flying the low tier (the
// 1024² ground map) unless its link names one (#267, docs/architecture/map-look.md §6).
import { test as base, expect } from '@playwright/test';
import { lowTierByDefault } from './low-tier.js';

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(lowTierByDefault);
    await use(context);
  },
});

export { expect };
