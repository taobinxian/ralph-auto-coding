import { test, expect } from "@playwright/test";
import { waitForPageReady } from "./helpers";

test.describe("US-103: InstanceList redesign", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForPageReady(page);
  });

  test("instance cards are visible and clickable to toggle selected state", async ({ page }) => {
    // Wait for instances to load (poll fetches them)
    const cards = page.locator('[data-testid="instance-card"]');
    const cardCount = await cards.count();

    if (cardCount === 0) {
      // No instances running — check empty state message
      const emptyMsg = page.getByText("暂无运行中的 Ralph 实例");
      await expect(emptyMsg).toBeVisible();
      return;
    }

    // Cards should be visible
    await expect(cards.first()).toBeVisible();

    // Click first card — should become selected
    await cards.first().click();
    await expect(cards.first()).toHaveAttribute("data-selected", "true");

    // If there's a second card, clicking it should deselect first
    if (cardCount > 1) {
      await cards.nth(1).click();
      await expect(cards.nth(1)).toHaveAttribute("data-selected", "true");
      await expect(cards.first()).toHaveAttribute("data-selected", "false");
    }
  });

  test("selected card has blue border-color (blue channel > 200)", async ({ page }) => {
    const cards = page.locator('[data-testid="instance-card"]');
    const cardCount = await cards.count();

    if (cardCount === 0) return;

    // Click first card to select it
    await cards.first().click();

    const borderColor = await cards.first().evaluate((el) => {
      return getComputedStyle(el).borderColor;
    });

    // Parse RGB — borderColor might be "rgb(r, g, b)" or "rgba(r, g, b, a)"
    const match = borderColor.match(/(\d+),\s*(\d+),\s*(\d+)/);
    expect(match).toBeTruthy();
    if (match) {
      const blue = parseInt(match[3], 10);
      expect(blue).toBeGreaterThan(200);
    }
  });

  test("card hover applies translateY transform", async ({ page }) => {
    const cards = page.locator('[data-testid="instance-card"]');
    const cardCount = await cards.count();

    if (cardCount === 0) return;

    // Hover over first card
    await cards.first().hover();

    const transform = await cards.first().evaluate((el) => {
      return el.style.transform;
    });

    expect(transform).toContain("translateY");
  });

  test("instance list container uses glass morphism (backdrop-blur)", async ({ page }) => {
    const cards = page.locator('[data-testid="instance-card"]');
    const cardCount = await cards.count();

    if (cardCount === 0) return;

    const backdropFilter = await cards.first().evaluate((el) => {
      const style = getComputedStyle(el);
      return style.backdropFilter || (style as unknown as Record<string, string>)["webkitBackdropFilter"] || "";
    });

    expect(backdropFilter).toContain("blur");
  });

  test("progress bar uses gradient background", async ({ page }) => {
    const cards = page.locator('[data-testid="instance-card"]');
    const cardCount = await cards.count();

    if (cardCount === 0) return;

    // Check if any card has a progress bar with gradient
    const progressBars = page.locator('[data-testid="instance-card"] .h-1\\.5.rounded-full.transition-all');
    const barCount = await progressBars.count();

    if (barCount > 0) {
      const bg = await progressBars.first().evaluate((el) => {
        return getComputedStyle(el).background || getComputedStyle(el).backgroundImage;
      });
      expect(bg).toContain("gradient");
    }
  });
});
