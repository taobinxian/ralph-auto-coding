import { test, expect } from "@playwright/test";
import { waitForPageReady } from "./helpers";

test.describe("US-107: Modal dialogs redesign", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForPageReady(page);
  });

  test("FolderPicker modal is visible with backdrop-filter on overlay", async ({ page }) => {
    // Click the browse button to open FolderPicker
    const browseButton = page.getByRole("button", { name: "浏览" });
    await browseButton.click();

    // Modal overlay should be visible
    const overlay = page.locator('[data-testid="folder-picker-overlay"]');
    await expect(overlay).toBeVisible();

    // Overlay should have backdrop-filter (backdrop-blur-sm)
    const backdropFilter = await overlay.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return style.backdropFilter || (style as unknown as Record<string, string>).webkitBackdropFilter || "";
    });
    expect(backdropFilter).toContain("blur");
  });

  test("FolderPicker modal can be closed via cancel button", async ({ page }) => {
    // Open FolderPicker
    const browseButton = page.getByRole("button", { name: "浏览" });
    await browseButton.click();

    const overlay = page.locator('[data-testid="folder-picker-overlay"]');
    await expect(overlay).toBeVisible();

    // Click cancel button
    const cancelButton = page.locator('[data-testid="folder-picker-cancel"]');
    await cancelButton.click();

    // Modal should be gone
    await expect(overlay).not.toBeVisible();
  });

  test("FolderPicker modal has dark glass-morphism styling", async ({ page }) => {
    const browseButton = page.getByRole("button", { name: "浏览" });
    await browseButton.click();

    const overlay = page.locator('[data-testid="folder-picker-overlay"]');
    await expect(overlay).toBeVisible();

    // The modal container (child of overlay) should have backdrop-blur-xl
    const modalContainer = overlay.locator("> div").first();
    const backdropFilter = await modalContainer.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return style.backdropFilter || (style as unknown as Record<string, string>).webkitBackdropFilter || "";
    });
    expect(backdropFilter).toContain("blur");

    // Should not have bg-white class (dark theme)
    const classNames = await modalContainer.getAttribute("class");
    expect(classNames).not.toContain("bg-white");
  });
});
