import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  define: {
    // Versions the offline cache: each build registers the service worker with a new id.
    __BUILD_ID__: JSON.stringify(Date.now().toString(36)),
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 2000,
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
