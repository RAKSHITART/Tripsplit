// NOT RUN where this project was built (no browser could be installed there). Written against the real labels and structure of the redesigned UI; expect to adjust a selector or two on the first run.
// Needs: a running app, a REAL Supabase project with migrations 0001-0009 applied and "Confirm email" turned OFF (or use a test project), and a browser: npx playwright install chromium
import { test, expect, type Browser, type Page } from "@playwright/test";
test.describe.configure({ mode: "serial" });
const run = Math.random().toString(36).slice(2, 7), PW = "demo-password-123";
const email = (n: string) => `${n.toLowerCase()}.${run}@example.test`;
async function newPerson(browser: Browser, name: string, next = ""): Promise<Page> {
  const page = await (await browser.newContext()).newPage(); await page.goto("/signup" + next);
  await page.getByLabel("Your name").fill(name); await page.getByLabel("Email").fill(email(name)); await page.getByLabel("Password", { exact: true }).fill(PW);
  await page.getByRole("button", { name: "Create account" }).click(); return page;
}
async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage(); await page.goto("/login");
  await page.getByLabel("Email").fill(email(name)); await page.getByLabel("Password", { exact: true }).fill(PW); await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/); return page;
}
let tripUrl = "", inviteUrl = "";
test("landing page has the required headline and calls to action", async ({ page }) => {
  await page.goto("/"); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plan the trip together. Split the expenses fairly.");
  await expect(page.getByRole("link", { name: "Create Your Trip" }).first()).toBeVisible(); await expect(page.getByRole("link", { name: "Join a Trip" })).toBeVisible();
});
test("admin creates a trip and gets an invitation link; a friend joins from the link; admin approves", async ({ browser }) => {
  const asha = await newPerson(browser, "Asha"); await expect(asha).toHaveURL(/\/dashboard/); await expect(asha.getByText("Your next adventure starts here.")).toBeVisible();
  await asha.goto("/trips/new"); await asha.getByLabel("Trip name").fill("Goa Weekend"); await asha.getByLabel("Destination").fill("Goa"); await asha.getByRole("button", { name: "Create trip" }).click();
  await expect(asha.getByText("Your trip is ready")).toBeVisible(); tripUrl = asha.url().split("?")[0]!; inviteUrl = await asha.locator("#invite-link").inputValue(); expect(inviteUrl).toContain("/join?code="); expect(inviteUrl).not.toContain("undefined");
  await asha.getByRole("button", { name: "Copy link" }).click(); await expect(asha.getByRole("button", { name: /Copied/ })).toBeVisible();
  const ravi = await browser.newPage(); await ravi.goto(inviteUrl); await expect(ravi).toHaveURL(/\/login/); await ravi.getByRole("link", { name: "Create an account" }).click();
  await ravi.getByLabel("Your name").fill("Ravi"); await ravi.getByLabel("Email").fill(email("Ravi")); await ravi.getByLabel("Password", { exact: true }).fill(PW); await ravi.getByRole("button", { name: "Create account" }).click();
  await expect(ravi.getByText("Invited by Asha")).toBeVisible(); await ravi.getByRole("button", { name: "Ask to join this trip" }).click(); await expect(ravi.getByText("Request sent")).toBeVisible();
  await asha.goto(tripUrl + "/members"); await asha.getByRole("button", { name: "Approve" }).click(); await expect(asha.getByText("Member approved")).toBeVisible();
});
test("shared expense with live preview, private expense invisible to the admin, payment needs confirmation", async ({ browser }) => {
  const ravi = await signIn(browser, "Ravi");
  await ravi.goto(tripUrl + "/expenses/new"); await ravi.getByLabel("What was it for?").fill("Dinner"); await ravi.getByLabel(/Total amount/).fill("1000");
  await expect(ravi.getByText("Split preview")).toBeVisible(); await expect(ravi.getByText("₹500.00").first()).toBeVisible();
  await ravi.getByRole("button", { name: "Save shared expense" }).click(); await expect(ravi.getByText("Expense added")).toBeVisible();
  await ravi.goto(tripUrl + "/private/new"); await ravi.getByLabel("What was it for?").fill("Secret gift"); await ravi.getByLabel("Amount").fill("777"); await ravi.getByRole("button", { name: "Save private expense" }).click(); await expect(ravi.getByText("Secret gift")).toBeVisible();
  const asha = await signIn(browser, "Asha"); await asha.goto(tripUrl + "/private"); await expect(asha.getByText("Secret gift")).toHaveCount(0);
  await asha.goto(tripUrl + "/balances"); await expect(asha.getByText(/suggestions, not payments/)).toBeVisible();
  await expect(asha.locator("main")).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/);   // names, never internal ids
  // Ravi paid for dinner, so Asha is the one who owes.
  await asha.getByRole("link", { name: /^Pay / }).click(); await asha.getByRole("button", { name: /I have paid/ }).click(); await expect(asha.getByText("Waiting for confirmation")).toBeVisible();
  await ravi.goto(tripUrl + "/settlements"); await ravi.getByRole("button", { name: "Yes, I received it" }).click(); await expect(ravi.getByText("Payment confirmed")).toBeVisible();
});
test("navigation: desktop top bar and trip tabs; phone bottom bar; no sideways scrolling", async ({ browser, isMobile }) => {
  const asha = await signIn(browser, "Asha"); await asha.goto(tripUrl);
  if (isMobile) await expect(asha.getByRole("navigation", { name: "Main (mobile)" })).toBeVisible(); else await expect(asha.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
  await expect(asha.getByRole("navigation", { name: "Trip sections" }).getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  for (const path of ["/dashboard", "/trips", tripUrl.replace(/^https?:\/\/[^/]+/, ""), tripUrl.replace(/^https?:\/\/[^/]+/, "") + "/balances", tripUrl.replace(/^https?:\/\/[^/]+/, "") + "/expenses/new"]) {
    await asha.goto(path); expect(await asha.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `no horizontal scroll on ${path}`).toBe(true);
  }
});
