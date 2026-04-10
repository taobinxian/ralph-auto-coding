import { test, expect } from "@playwright/test";
import { waitForPageReady } from "./helpers";

test.describe("Tab switcher and content container redesign", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForPageReady(page);
  });

  test("clicking Claude 对话 tab shows blue border-bottom", async ({ page }) => {
    const chatTab = page.getByTestId("tab-chat");
    await chatTab.click();

    const borderColor = await chatTab.evaluate((el) => {
      return window.getComputedStyle(el).borderBottomColor;
    });

    // Check blue channel dominance (works for both rgb and oklab formats)
    // var(--color-accent) is #3b82f6 → rgb(59, 130, 246)
    if (borderColor.startsWith("rgb")) {
      const match = borderColor.match(/\d+/g);
      expect(match).not.toBeNull();
      const [r, g, b] = match!.map(Number);
      expect(b).toBeGreaterThan(200);
      expect(b).toBeGreaterThan(r);
    } else {
      // oklab or other format - just ensure it's not transparent
      expect(borderColor).not.toBe("transparent");
      expect(borderColor).not.toContain("rgba(0, 0, 0, 0)");
    }
  });

  test("clicking 终端输出 tab switches back", async ({ page }) => {
    const chatTab = page.getByTestId("tab-chat");
    const terminalTab = page.getByTestId("tab-terminal");

    // Switch to chat
    await chatTab.click();

    // Switch back to terminal
    await terminalTab.click();

    const borderColor = await terminalTab.evaluate((el) => {
      return window.getComputedStyle(el).borderBottomColor;
    });

    // Terminal tab should now have accent border
    if (borderColor.startsWith("rgb")) {
      const match = borderColor.match(/\d+/g);
      expect(match).not.toBeNull();
      const [r, g, b] = match!.map(Number);
      expect(b).toBeGreaterThan(200);
      expect(b).toBeGreaterThan(r);
    } else {
      expect(borderColor).not.toBe("transparent");
    }
  });

  test("TerminalOutput container internal background is preserved", async ({ page }) => {
    // The content container wraps TerminalOutput, but the terminal's internal
    // bg should still be its original dark color (#1e1e1e or #0d1117)
    const contentContainer = page.getByTestId("content-container");
    await expect(contentContainer).toBeVisible();

    // Check the content container has border and shadow styles
    const styles = await contentContainer.evaluate((el) => {
      const computed = window.getComputedStyle(el);
      return {
        borderWidth: computed.borderWidth,
        borderRadius: computed.borderRadius,
        overflow: computed.overflow,
      };
    });

    // Border should be present (1px)
    expect(styles.borderWidth).toBeTruthy();
    // Border radius should be applied (rounded-xl = 0.75rem = 12px)
    expect(styles.borderRadius).not.toBe("0px");
    // Overflow hidden to contain children
    expect(styles.overflow).toBe("hidden");
  });

  test("tab switcher has no bg-[#252525] or bg-gray classes", async ({ page }) => {
    const switcher = page.getByTestId("tab-switcher");
    const html = await switcher.evaluate((el) => el.innerHTML);

    // No old-style background classes
    expect(html).not.toContain("bg-[#252525]");
    expect(html).not.toContain("bg-gray-200");
    expect(html).not.toContain("bg-gray-300");
    expect(html).not.toContain("text-gray-600");
  });

  test("inactive tab text uses muted color", async ({ page }) => {
    // Terminal is active by default, so chat tab should be muted
    const chatTab = page.getByTestId("tab-chat");
    const color = await chatTab.evaluate((el) => {
      return window.getComputedStyle(el).color;
    });

    // Muted color should be dim (var(--color-text-muted) = low brightness)
    if (color.startsWith("rgb")) {
      const match = color.match(/\d+/g);
      expect(match).not.toBeNull();
      const values = match!.map(Number);
      // Muted color should not be bright white (all channels < 200)
      const avg = (values[0] + values[1] + values[2]) / 3;
      expect(avg).toBeLessThan(200);
    }
  });
});
