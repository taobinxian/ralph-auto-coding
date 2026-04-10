import { test, expect } from "@playwright/test";
import { waitForPageReady } from "./helpers";

test.describe("US-102: Header Bar", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForPageReady(page);
  });

  test("page contains 'Ralph Dashboard' text", async ({ page }) => {
    await expect(page.getByText("Ralph Dashboard")).toBeVisible();
  });

  test("header bar has backdrop-filter CSS property", async ({ page }) => {
    const header = page.getByTestId("header-bar");
    await expect(header).toBeVisible();
    const backdropFilter = await header.evaluate(
      (el) => window.getComputedStyle(el).backdropFilter
    );
    expect(backdropFilter).not.toBe("none");
    expect(backdropFilter).not.toBe("");
  });

  test("running instance count is a numeric text", async ({ page }) => {
    const runningCount = page.getByTestId("running-count");
    await expect(runningCount).toBeVisible();
    const text = await runningCount.textContent();
    expect(text).toMatch(/\d+\s*个运行中/);
  });
});
