import { expect, test } from '@playwright/test';

test('phone login stays hidden when its feature flag is off', async ({ page }) => {
  await page.route('**/api/v1/feature-flags', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ flags: { website_maintenance: false, phone_login_enabled: false } }) }));
  await page.route('https://accounts.google.com/**', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.google={accounts:{id:{initialize:function(){},renderButton:function(element){var button=document.createElement("button");button.textContent="Continue with Google";element.appendChild(button)}}}};' }));
  await page.goto('/login');
  await expect(page.getByLabel('Phone Number')).toHaveCount(0);
  await expect(page.getByText('Continue with Google')).toBeVisible();
});
