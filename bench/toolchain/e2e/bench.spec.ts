import { test, expect } from '@playwright/test';

test('built SPA renders the grid', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('sveltefin toolchain bench');
  await expect(page.getByTestId('count')).toHaveText('12 of 12');
  await expect(page.getByTestId('card')).toHaveCount(12);
});
