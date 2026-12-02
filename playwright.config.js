import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL: "http://127.0.0.1:4173",
    browserName: "chromium",
  },
  webServer: {
    command:
      "deno serve --frozen --host 127.0.0.1 --port 4173 --allow-read=./build server.ts",
    url: "http://127.0.0.1:4173/",
    reuseExistingServer: false,
  },
});
