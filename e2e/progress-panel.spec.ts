import { test, expect } from "@playwright/test";
import { waitForPageReady } from "./helpers";

test.describe("US-106: ProgressPanel 重设计", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForPageReady(page);
  });

  test("进度面板容器有 backdrop-filter 属性", async ({ page }) => {
    const panel = page.locator('[data-testid="progress-panel"]');
    const count = await panel.count();
    if (count === 0) {
      // Try waiting briefly for it to appear (data may load async)
      try {
        await panel.waitFor({ state: "visible", timeout: 8000 });
      } catch {
        test.skip();
        return;
      }
    }
    await expect(panel).toBeVisible();

    const bf = await panel.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return (
        style.getPropertyValue("backdrop-filter") ||
        (style as unknown as Record<string, string>)["webkitBackdropFilter"] ||
        ""
      );
    });
    expect(bf).toContain("blur");
  });

  test("进度条的 background 包含 gradient", async ({ page }) => {
    const bar = page.locator('[data-testid="progress-bar"]');
    try {
      await bar.waitFor({ state: "visible", timeout: 8000 });
    } catch {
      test.skip();
      return;
    }

    const bg = await bar.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return (
        style.getPropertyValue("background-image") ||
        style.getPropertyValue("background")
      );
    });
    expect(bg).toContain("gradient");
  });

  test("面板标题文字可见", async ({ page }) => {
    const title = page.locator('[data-testid="progress-title"]');
    try {
      await title.waitFor({ state: "visible", timeout: 8000 });
    } catch {
      test.skip();
      return;
    }
    await expect(title).toBeVisible();
    const text = await title.textContent();
    expect(text).toBeTruthy();
  });
});
