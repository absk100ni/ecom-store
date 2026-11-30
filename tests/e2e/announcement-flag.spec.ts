import { expect, Page, test } from '@playwright/test';

async function mockCatalog(page: Page) {
  await page.route('**/api/v1/categories**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ categories: [] }) }));
  await page.route('**/api/v1/products**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ products: [], total: 0, page: 1, total_pages: 0 }) }));
}

test('shipping pricing announcement follows its public feature flag', async ({ page }) => {
  let enabled = true;
  await mockCatalog(page);
  await page.route('**/api/v1/feature-flags', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ flags: { website_maintenance: false, free_shipping_banner_enabled: enabled } }),
  }));

  await page.goto('/');
  await expect(page.getByText('Shipping: ₹89 up to ₹999 · 10% above ₹999')).toBeVisible();

  enabled = false;
  await page.reload();
  await expect(page.getByText('Shipping: ₹89 up to ₹999 · 10% above ₹999')).toHaveCount(0);
  // The store itself remains available; only the announcement is hidden.
  await expect(page.getByRole('heading', { name: 'Parts and equipment for the work that matters.' })).toBeVisible();
});
