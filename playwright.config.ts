import { defineConfig } from '@playwright/test';

// Runs against the local network (start it first: npm run demo:local -- --no-page), or against
// testnet with E2E_NETWORK=testnet, which is slower.
const network = process.env.E2E_NETWORK ?? 'local';

export default defineConfig({
  testDir: 'tests',
  timeout: 900_000,
  expect: { timeout: 90_000 }, // each step waits for real transactions to settle
  fullyParallel: false,
  workers: 1, // the tests share the server's fee-paying accounts
  retries: 0,
  use: {
    baseURL: 'http://localhost:5297',
    actionTimeout: 90_000,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite --port 5297 --strictPort',
    env: { VITE_NETWORK: network },
    url: 'http://localhost:5297',
    reuseExistingServer: false,
  },
});
