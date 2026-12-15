import { defineConfig } from 'vitest/config';

// Run against Geth with Node's fetch, without the extension's DOM and RPC mocks.
export default defineConfig({
  test: { include: ['src/core/simulation/**/*.test.ts'] },
});
