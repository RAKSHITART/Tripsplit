import { defineConfig, devices } from "@playwright/test";
/** Real-browser tests (desktop + phone layouts). Needs: a running app (npm run build && npm start), a REAL Supabase project with migrations applied
 *  and "Confirm email" turned off, and a browser (npx playwright install chromium). Set BASE_URL (default http://localhost:3000). */
export default defineConfig({
  testDir: "tests/playwright", timeout: 120_000, fullyParallel: false, workers: 1, retries: 0, reporter: "list",
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:3000", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }, { name: "mobile", use: { ...devices["Pixel 7"] } }],
});
