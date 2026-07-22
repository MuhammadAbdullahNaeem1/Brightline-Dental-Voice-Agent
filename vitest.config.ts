import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";

export default defineConfig(({ mode }) => ({
  test: {
    // Tool tests read env at import time; load .env.local the way Next does.
    env: { ...loadEnv(mode, process.cwd(), ""), USE_MOCKS: "true" },
  },
}));
