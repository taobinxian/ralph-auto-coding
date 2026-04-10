import { test, expect } from "@playwright/test";
import { waitForPageReady } from "./helpers";

test.describe("US-101: 全局设计系统", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForPageReady(page);
  });

  test("body background-color 为深色（RGB 各通道 < 30）", async ({ page }) => {
    const bgColor = await page.evaluate(() => {
      return window.getComputedStyle(document.body).backgroundColor;
    });
    // Parse rgb(r, g, b)
    const match = bgColor.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
    expect(match).toBeTruthy();
    const [, r, g, b] = match!.map(Number);
    expect(r).toBeLessThan(30);
    expect(g).toBeLessThan(30);
    expect(b).toBeLessThan(30);
  });

  test("页面包含 --color-accent CSS 变量", async ({ page }) => {
    const accent = await page.evaluate(() => {
      return window.getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim();
    });
    expect(accent).toBeTruthy();
    expect(accent).toContain("#3b82f6");
  });

  test("main 元素无 bg-gray-50 类名残留", async ({ page }) => {
    const mainHasBgGray50 = await page.evaluate(() => {
      const main = document.querySelector("main");
      return main ? main.className.includes("bg-gray-50") : false;
    });
    expect(mainHasBgGray50).toBe(false);
  });
});
