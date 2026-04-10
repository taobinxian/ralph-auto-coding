import { Page, expect } from '@playwright/test';

/**
 * Wait for the page to be fully ready (loaded and hydrated).
 */
export async function waitForPageReady(page: Page) {
  await page.waitForLoadState('networkidle');
  // Wait for Next.js hydration - the body should have content
  await expect(page.locator('body')).not.toBeEmpty();
}
