import { test, expect } from '@playwright/test';
import { waitForPageReady } from './helpers';

test.describe('Smoke Test', () => {
  test('homepage is accessible and contains Ralph Dashboard title', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await waitForPageReady(page);

    // Verify the page contains "Ralph Dashboard" text
    await expect(page.getByText('Ralph Dashboard')).toBeVisible({ timeout: 15000 });
  });
});
