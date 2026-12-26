import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, Page, test } from "@playwright/test";
import { ensureWidgetBuild } from "./widget_build";

test.beforeAll(async () => {
  await ensureWidgetBuild();
});

async function stubScores(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const places: Record<string, unknown> = {
      M20: { name: "M20", area: "Didsbury", lat: 53.42, lon: -2.23 },
      Manchester: { name: "Manchester", lat: 53.48, lon: -2.24 },
      Leeds: { name: "Leeds", lat: 53.8, lon: -1.55 },
      "Warrington, Cheshire": { name: "Warrington", lat: 53.39, lon: -2.59 },
      "London, EC1": { name: "EC1", area: "London", lat: 51.52, lon: -0.1 },
    };
    window.fetch = async (_input, init) => {
      const { locationName } = JSON.parse(String(init?.body)) as { locationName: string };
      const place = places[locationName];
      const body = place ? { status: "ok", score: 1, place } : { status: "no_data" };
      return new Response(JSON.stringify(body), { status: 200 });
    };
  });
}

const example = (name: string) => pathToFileURL(resolve("examples/job-board", name)).toString();

test("one postcode personalises every card and carries over to the job page", async ({ page }) => {
  await stubScores(page);
  await page.goto(example("index.html"));
  const pills = page.locator(".carbonrank-widget__pill");
  await expect(pills).toHaveCount(6);
  await expect(pills.nth(0)).toHaveText("See your commute");
  await expect(pills.nth(4)).toContainText("No commute");
  await expect(pills.nth(5)).toBeDisabled();

  await pills.nth(1).click();
  const dialog = page.getByRole("dialog", { name: "Climate Policy Analyst" });
  await expect(dialog.getByLabel("Where would you travel from?")).toBeFocused();
  await page.keyboard.type("M20 4AB");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("heading", { name: "Your commute to Leeds" })).toBeVisible();

  await dialog.getByRole("radio", { name: /^Train/ }).check();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(pills.nth(1)).toBeFocused();
  await expect(pills.nth(1)).toContainText("by train, 3 days a week");
  await expect(page.getByText("Greenest commute here")).toHaveCount(1);

  await page.getByRole("link", { name: "Energy Data Analyst" }).click();
  await expect(page.getByRole("heading", { name: "Your commute to Manchester" })).toBeVisible();
  await expect(page.getByText("From M20, Didsbury")).toBeVisible();
  await expect(page.getByText("How would you get there?")).toBeHidden();
  await page.getByText("Compare ways to travel").click();
  await expect(page.getByRole("radio", { name: "2 days" })).toBeChecked();
  await expect(page.getByRole("radio", { name: /^Train/ })).toBeChecked();
});

test("fits a small phone without scrolling sideways", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await stubScores(page);
  await page.goto(example("job.html"));
  await page.getByLabel("Where would you travel from?").fill("M20");
  await page.getByRole("button", { name: "Show my commute" }).click();
  await page.getByText("Compare ways to travel").click();
  await expect(page.getByRole("radio", { name: /^Car/ })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

test("shortlists jobs across pages and compares them side by side", async ({ page }) => {
  await stubScores(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(example("index.html"));
  await page.getByRole("button", { name: "Shortlist Climate Policy Analyst" }).click();
  await expect(page.getByRole("button", { name: "Your shortlist, 1 job" })).toBeVisible();

  await page.getByRole("link", { name: "Energy Data Analyst" }).click();
  await page.getByRole("button", { name: "Shortlist", exact: true }).click();
  await expect(page.getByRole("button", { name: "Shortlisted" })).toBeVisible();
  await page.locator(".carbonrank-widget--tray button").click();

  const dialog = page.getByRole("dialog", { name: "Your shortlist" });
  await dialog.getByLabel("Where would you travel from?").fill("M20");
  await page.keyboard.press("Enter");
  await expect(dialog.getByText("by car, 2 days a week")).toBeVisible();
  await expect(dialog.getByText("by car, 3 days a week")).toBeVisible();
  await expect(dialog.getByText(/^Energy Data Analyst has the least travel/)).toBeVisible();
  await dialog.getByRole("radio", { name: "Train" }).check();
  await expect(dialog.getByText("by train, 2 days a week")).toBeVisible();
  const overflow = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(overflow).toBe(0);
  await page.keyboard.press("Escape");

  await page.goBack();
  await expect(page.getByRole("button", { name: "Shortlist Energy Data Analyst" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".carbonrank-widget__pill").nth(1)).toContainText("by train");
  await page.getByRole("button", { name: "Compare 2 jobs" }).click();
  await dialog.getByRole("button", { name: "Clear shortlist" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".carbonrank-widget--tray")).toBeHidden();
});
