import { defineConfig, devices } from "@playwright/test";

const port = 8799;
const stateDirectory = ".wrangler/browser-test";

export default defineConfig({
  testDir: "tests/browser",
  outputDir: "test-results",
  // 1つのローカルサーバーと保存先を共有するため、順番に実行する。
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    locale: "ja-JP",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    // 開発用や本番の保存先とは別の、毎回空にする手元の保存先を使う。
    // --env-fileは、手元の.dev.varsにあるAPIキーを読み込ませないために指定する。
    command: `rm -rf ${stateDirectory} && wrangler dev --port ${port} --persist-to ${stateDirectory} --env-file tests/browser/empty.env --var DEV_USER_ID:browser-test`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
  },
});
