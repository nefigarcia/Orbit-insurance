import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    env: { ORBIT_SILENT_LOGS: "1", APP_SECRET: "unit-test-secret", AGENCY_PHONE: "8015550142" },
  },
});
