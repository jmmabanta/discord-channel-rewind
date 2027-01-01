import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "core/src/**/*.test.ts",
      "collector/src/**/*.test.ts",
      "bot/src/**/*.test.ts",
      "web/src/**/*.test.ts",
    ],
  },
});
