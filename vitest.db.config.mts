import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Integration tests against the ISOLATED test database only.
// Run via `npm run test:db`, which sets DATABASE_URL from TEST_DATABASE_URL and refuses to
// run if it matches the primary database.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: {
    include: ["tests/db/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    setupFiles: ["tests/db/setup.ts"],
    env: { ORBIT_SILENT_LOGS: "1", APP_SECRET: "db-test-secret", AGENCY_PHONE: "8015550142", NOTIFY_PROVIDER: "console" },
  },
});
