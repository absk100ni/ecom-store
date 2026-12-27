import { expect, Page, test } from '@playwright/test';

const product = {
  id: 'product-1',
  slug: 'led-work-light',
  name: '20W LED Work Light',
  description: 'Portable work light with a metal housing and adjustable stand.',
  category: 'lighting',
  price: 129900,
  compare_at_price: 149900,
  stock: 4,
  sku: 'LGT-WORK-20W',
  weight: 850,
  length_cm: 24,
  width_cm: 18,
  height_cm: 12,
  gst_percent: 18,
  hsn_code: '9405',
  is_active: true,
  thumbnail: 'https://images.example.test/work-light-main.webp',
  images: ['https://images.example.test/work-light-side.webp'],
  tags: ['work light', '20W'],
  advance_percent: 20,
};

const secondProduct = {
  ...product,
  id: 'product-2',
  slug: 'copper-wire-roll',
  name: 'Copper Wire Roll',
  category: 'electrical',
  price: 49900,
  compare_at_price: 0,
  stock: 12,
  sku: 'ELE-WIRE-01',
  thumbnail: '',
  images: [],
};

async function mockStoreApi(page: Page) {
  let orderStatus = 'confirmed';
  let pendingPaid = false;
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: `window.google={accounts:{id:{initialize:function(options){window.__googleCallback=options.callback},renderButton:function(element){var button=document.createElement('button');button.textContent='Continue with Google';button.onclick=function(){window.__googleCallback({credential:'google-test-token'})};element.appendChild(button)}}}};`,
  }));
  await page.route('https://checkout.razorpay.com/**', (route) => route.abort());
  await page.route('https://sdk.cashfree.com/**', (route) => route.abort());
  await page.route('https://images.example.test/**', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#e2e8f0"/></svg>' }));

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    const method = request.method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/checkout/status' && method === 'GET') return json({ enabled: true });
    if (path === '/feature-flags' && method === 'GET') return json({ flags: { website_maintenance: false, phone_login_enabled: false, guest_checkout_enabled: true } });
    if (path === '/auth/google' && method === 'POST') {
      return json({ token: 'customer-token', user: { id: 'user-1', name: 'A Customer', email: 'customer@example.com', phone: '' } });
    }
    if (path === '/user' && method === 'GET') return json({ id: 'user-1', name: 'A Customer', email: 'customer@example.com', phone: '' });
    if (path === '/user' && method === 'PUT') return json({ message: 'Profile updated' });
    if (path === '/user/addresses' && method === 'GET') return json({ addresses: [] });
    if (path === '/user/addresses' && method === 'POST') return json({ address: { id: 'address-1', name: 'A Customer', line1: '10 Market Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999', is_default: true } }, 201);
    if (path === '/wishlist' && method === 'GET') return json({ wishlist: [{ product_id: product.id, product }] });
    if (path === '/wishlist' && method === 'POST') return json({ message: 'Added to wishlist' });
    if (path.startsWith('/wishlist/') && method === 'DELETE') return json({ message: 'Removed from wishlist' });
    if (path === '/reviews' && method === 'POST') return json({ id: 'review-new', rating: 5, comment: 'Solid build quality' }, 201);

    if (path === '/categories' || path === '/categories/tree') {
      return json({ categories: [
        { id: 'cat-1', name: 'Lighting', slug: 'lighting', level: 1, is_active: true, children: [] },
        { id: 'cat-2', name: 'Electrical', slug: 'electrical', level: 1, is_active: true, children: [] },
      ] });
    }
    if (path === '/products' && method === 'GET') {
      const items = url.searchParams.get('category') === 'electrical' ? [secondProduct] : [product, secondProduct];
      return json({ products: items, total: items.length, page: 1, limit: 6, total_pages: 1 });
    }
    if (path === '/products/product-1' || path === '/products/led-work-light') return json(product);
    if (path === '/products/product-2' || path === '/products/copper-wire-roll') return json(secondProduct);
    if (path === '/reviews/product/product-1') {
      return json({ reviews: [{ id: 'review-1', rating: 4, comment: 'Useful on site', user_name: 'Customer', is_verified: true }], total: 2, total_reviews: 2, average_rating: 4.5 });
    }
    if (path === '/shipping/serviceability/121003') {
      return json({ pincode: '121003', serviceable: true, cod_available: true, estimated_days: 3, estimated_delivery: 'Tue, 17 Nov', source: 'shipmozo' });
    }
    if (path === '/cart/add' && method === 'POST') return json({ message: 'Item added' });
    if (path === '/coupons/validate' && method === 'POST') return json({ valid: true, discount: 10000 });
    if (path === '/guest/orders' && method === 'POST') {
      return json({ order: { id: 'order-guest-1', order_number: 'ORD-10001', total: 129900, advance_amount: 26000, cod_amount: 103900 }, guest_token: 'guest-token' }, 201);
    }
    if (path === '/guest/payment/create' && method === 'POST') return json({ gateway: 'mock', order_id: 'order-guest-1', amount: 27000 });
    if (path === '/guest/payment/verify' && method === 'POST') return json({ message: 'Payment verified', order_number: 'ORD-10001' });
    if (path === '/guest/orders/track' && method === 'GET') {
      return json({ order_number: 'ORD-10001', status: 'processing', payment_status: 'paid', total: 134800, advance_amount: 27000, cod_amount: 107800, created_at: '2026-11-14T10:00:00Z', items: [{ name: product.name, quantity: 1, price: product.price, image: product.thumbnail }], tracking: { awb: 'AWB123', courier_name: 'Test Courier', tracking_url: 'https://panel.shipmozo.com/track-order?uid=pub-test&awb=AWB123', customer_status: 'out_for_delivery', last_updated: '2026-11-14T12:00:00Z' } });
    }
    if (path === '/contact' && method === 'POST') return json({ message: 'Message received' }, 201);
    if (path === '/orders/order-delivered' && method === 'GET') return json({ id: 'order-delivered', order_number: 'ORD-30001', status: 'delivered', payment_status: 'paid', payment_plan: 'full', total: product.price, delivered_at: new Date().toISOString(), items: [{ product_id: product.id, name: product.name, quantity: 2, price: product.price }], shipping_address: { name: 'A Customer', line1: '10 Market Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999' } });
    if (path === '/orders/order-delivered/tracking' && method === 'GET') return json({ customer_status: 'delivered' });
    if (path === '/orders/order-delivered/return' && method === 'GET') return json({ error: 'No return request found' }, 404);
    if (path === '/orders/order-delivered/return' && method === 'POST') return json({ return_request: { id: 'return-1', order_id: 'order-delivered', status: 'requested', type: 'return' } }, 201);
    if (path === '/orders/order-pending' && method === 'GET') return json({ id: 'order-pending', order_number: 'ORD-40001', status: pendingPaid ? 'confirmed' : 'placed', payment_status: pendingPaid ? 'paid' : 'pending', payment_plan: 'full', total: product.price, advance_amount: product.price, cod_amount: 0, items: [{ product_id: product.id, name: product.name, quantity: 1, price: product.price }], shipping_address: { name: 'A Customer', line1: '10 Market Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999' } });
    if (path === '/orders/order-pending/tracking' && method === 'GET') return json({ error: 'Shipment not found' }, 404);
    if (path === '/orders/order-pending/return' && method === 'GET') return json({ error: 'No return request found' }, 404);
    if (path === '/payment/create' && method === 'POST') return json({ gateway: 'razorpay', razorpay_key_id: 'rzp_test_key', razorpay_order_id: 'order_gateway_1', amount: product.price, currency: 'INR' });
    if (path === '/payment/verify' && method === 'POST') { pendingPaid = true; return json({ message: 'Payment verified', order_number: 'ORD-40001' }); }
    if (path === '/orders' && method === 'GET') return json({ orders: [{ id: 'order-1', order_number: 'ORD-20001', status: orderStatus, payment_status: 'paid', payment_plan: 'full', total: product.price, advance_amount: product.price, cod_amount: 0, tracking_id: 'AWB-SIGNED-1', tracking_url: 'https://panel.shipmozo.com/track-order?uid=pub-test&awb=AWB-SIGNED-1', created_at: '2026-11-14T10:00:00Z', items: [{ product_id: product.id, name: product.name, quantity: 1, price: product.price }], shipping_address: { name: 'A Customer', line1: '10 Market Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999' } }] });
    if (path === '/orders/order-1' && method === 'GET') return json({ id: 'order-1', order_number: 'ORD-20001', status: orderStatus, payment_status: 'paid', payment_plan: 'full', total: product.price, advance_amount: product.price, cod_amount: 0, created_at: '2026-11-14T10:00:00Z', items: [{ product_id: product.id, name: product.name, quantity: 1, price: product.price }], shipping_address: { name: 'A Customer', line1: '10 Market Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999' } });
    if (path === '/orders/order-1/tracking' && method === 'GET') return json({ customer_status: 'order_placed' });
    if (path === '/orders/order-1/return' && method === 'GET') return json({ error: 'No return request found' }, 404);
    if (path === '/orders/order-1/cancel' && method === 'POST') { orderStatus = 'cancelled'; return json({ message: 'Order cancelled' }); }
    if (path === '/cart' && method === 'GET') return json({ cart: { items: [] }, total: 0 });
    return json({ error: `Unhandled test route ${method} ${path}` }, 404);
  });
}

test.beforeEach(async ({ page }) => {
  await mockStoreApi(page);
});

test('home uses truthful marketplace content', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Parts and equipment for the work that matters.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Shop by category' })).toBeVisible();
  await expect(page.getByText('20W LED Work Light').first()).toBeVisible();
  await expect(page.locator('header img[src="/lucubra-logo.png"]')).toBeVisible();
  await expect(page.locator('footer img[src="/lucubra-logo.png"]')).toBeVisible();
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.png');
  await expect(page.getByText(/Best Sellers|Deal of the Day|100% genuine/i)).toHaveCount(0);
  const footer = page.locator('footer');
  await expect(footer.getByRole('link', { name: 'Contact support' })).toHaveCount(0);
  await expect(footer.locator('a[href^="mailto:"]')).toHaveCount(0);
});

test('social links are highlighted below the banner and stay horizontal on mobile', async ({ page }) => {
  await page.goto('/');
  const hero = page.getByRole('heading', { name: 'Parts and equipment for the work that matters.' });
  const social = page.getByTestId('home-social-links');
  const categories = page.getByRole('heading', { name: 'Shop by category' });
  await expect(social.getByRole('heading', { name: 'Guides, reels and product updates' })).toBeVisible();
  await expect(social.getByRole('link')).toHaveCount(3);
  await expect(social.getByRole('link', { name: /Instagram/ })).toHaveAttribute('target', '_blank');
  await expect(social.getByRole('link', { name: /YouTube/ })).toHaveAttribute('target', '_blank');
  await expect(social.getByRole('link', { name: /Facebook/ })).toHaveAttribute('target', '_blank');
  const channelOrder = await social.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('aria-label')?.split(',')[0]));
  expect(channelOrder).toEqual(['YouTube', 'Instagram', 'Facebook']);

  // Phones have no hover state. Focus and active styles provide the equivalent
  // visual feedback for keyboard and touch/press interaction.
  const firstChannel = social.getByRole('link').first();
  await firstChannel.focus();
  await expect(firstChannel).toHaveCSS('background-color', 'rgb(251, 191, 36)');
  await expect(firstChannel).toHaveClass(/active:bg-amber-400/);

  const verticalOrder = await Promise.all([hero, social, categories].map(async (locator) => (await locator.boundingBox())?.y || 0));
  expect(verticalOrder[0]).toBeLessThan(verticalOrder[1]);
  expect(verticalOrder[1]).toBeLessThan(verticalOrder[2]);

  const linkRows = await social.getByRole('link').evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().top)));
  expect(Math.max(...linkRows) - Math.min(...linkRows)).toBeLessThanOrEqual(2);
});

test('catalog sends sorting and price filtering to the backend', async ({ page }, testInfo) => {
  const productRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/products?')) productRequests.push(request.url());
  });
  await page.goto('/products');
  await page.getByRole('combobox').selectOption('price_asc');
  if (testInfo.project.name.includes('mobile')) {
    await page.getByRole('button', { name: 'Filters' }).click();
  }
  await page.getByRole('button', { name: 'Under ₹500' }).click();
  await expect.poll(() => productRequests.some((url) => url.includes('sort=price_asc') && url.includes('max_price=49999'))).toBeTruthy();
});

test('catalog renders twelve products per page on desktop and mobile', async ({ page }) => {
  const twelveProducts = Array.from({ length: 12 }, (_, index) => ({
    ...product,
    id: `page-product-${index + 1}`,
    slug: `page-product-${index + 1}`,
    name: `Page Product ${index + 1}`,
    sku: `PAGE-${index + 1}`,
  }));
  let requestedLimit = '';
  await page.route('**/api/v1/products?**', async (route) => {
    const url = new URL(route.request().url());
    requestedLimit = url.searchParams.get('limit') || '';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ products: twelveProducts, total: 25, page: 1, limit: 12, total_pages: 3 }),
    });
  });
  await page.goto('/products');
  await expect(page.locator('article')).toHaveCount(12);
  await expect(page.getByText('Showing 1–12 of 25 products')).toBeVisible();
  expect(requestedLimit).toBe('12');
});

test('shipping pricing flag controls promotional rate messages', async ({ page }) => {
  let enabled = false;
  await page.route('**/api/v1/feature-flags', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ flags: { website_maintenance: false, guest_checkout_enabled: true, free_shipping_banner_enabled: enabled } }),
  }));

  await page.goto('/');
  await expect(page.getByText('Shipping: ₹89 up to ₹999 · 10% above ₹999')).toHaveCount(0);
  await expect(page.locator('footer').getByText('Clear shipping rates', { exact: true })).toHaveCount(0);

  await page.goto('/p/copper-wire-roll');
  await expect(page.getByText('Clear shipping', { exact: true })).toHaveCount(0);

  enabled = true;
  await page.reload();
  await expect(page.getByText('Shipping: ₹89 up to ₹999 · 10% above ₹999')).toBeVisible();
  await expect(page.locator('footer').getByText('Clear shipping rates', { exact: true })).toBeVisible();
  await expect(page.getByText('Clear shipping', { exact: true })).toBeVisible();
});

test('shipping charges and minimum online payment follow the new rules', async ({ page }) => {
  const cheapProduct = { ...product, id: 'cheap-product', slug: 'cheap-product', name: 'Low-cost Part', price: 10000, compare_at_price: 0, stock: 10, sku: 'CHEAP-1' };
  await page.addInitScript((item) => localStorage.setItem('guest_cart', JSON.stringify([item])), {
    product_id: cheapProduct.id, name: cheapProduct.name, price: cheapProduct.price, quantity: 1, stock: 10, advance_percent: 20,
  });
  await page.route('**/api/v1/products/cheap-product', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cheapProduct) }));

  await page.goto('/cart');
  await expect(page.getByText('₹89', { exact: true })).toBeVisible();
  await expect(page.getByText('₹189', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
  await page.getByLabel('Full Name *').fill('A Customer');
  await page.getByLabel('Address Line 1 *').fill('10 Market Road');
  await page.getByLabel('City *').fill('Faridabad');
  await page.getByLabel('State *').fill('Haryana');
  await page.getByLabel('Pincode *').fill('121003');
  await page.getByLabel('Phone *').fill('9999999999');
  await page.getByRole('button', { name: /Continue to Review/ }).click();
  const partialOption = page.getByText('Pay ₹89 now + ₹100 on delivery');
  await expect(partialOption).toBeVisible();
  await page.locator('label').filter({ hasText: 'Pay in full online' }).click();
  await expect(partialOption).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pay ₹189' })).toBeVisible();
  await page.locator('label').filter({ hasText: 'Pay ₹89 now' }).click();
  await expect(page.getByRole('button', { name: 'Pay ₹89 (Advance)' })).toBeVisible();
});

test('orders above ₹999 charge ten percent shipping', async ({ page }) => {
  const highProduct = { ...product, id: 'high-product', slug: 'high-product', name: 'High-value Part', price: 120000, compare_at_price: 0, stock: 10, sku: 'HIGH-1' };
  await page.addInitScript((item) => localStorage.setItem('guest_cart', JSON.stringify([item])), {
    product_id: highProduct.id, name: highProduct.name, price: highProduct.price, quantity: 1, stock: 10, advance_percent: 20,
  });
  await page.route('**/api/v1/products/high-product', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(highProduct) }));
  await page.goto('/cart');
  await expect(page.getByText('₹120', { exact: true })).toBeVisible();
  await expect(page.getByText('₹1,320', { exact: true })).toBeVisible();
});

test('product detail omits customer reviews and still shows gallery and delivery', async ({ page }) => {
  const reviewRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/reviews/product/')) reviewRequests.push(request.url());
  });
  await page.goto('/p/led-work-light');
  await expect(page.getByRole('heading', { name: product.name })).toBeVisible();
  await expect(page.getByRole('button', { name: /Reviews/ })).toHaveCount(0);
  await expect(page.getByText(/customer reviews|No customer reviews/i)).toHaveCount(0);
  expect(reviewRequests).toHaveLength(0);
  await expect(page.getByRole('button', { name: `View another image of ${product.name}` })).toHaveCount(2);
  await page.getByRole('button', { name: 'Specifications' }).click();
  await expect(page.getByText('GST rate', { exact: true })).toHaveCount(0);
  await expect(page.getByText('HSN code', { exact: true })).toHaveCount(0);
  await page.getByPlaceholder('Enter pincode').fill('121003');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByText(/Estimated delivery: Tue, 17 Nov/)).toBeVisible();
});

test('rate limits use one friendly retry message', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  await page.route('**/api/v1/cart/add', (route) => route.fulfill({
    status: 429,
    contentType: 'application/json',
    headers: { 'Retry-After': '600' },
    body: JSON.stringify({ error: 'Rate limit exceeded', retry_after_seconds: 600 }),
  }));
  await page.goto('/p/led-work-light');
  const addButton = page.getByRole('button', { name: 'Add to cart' }).first();
  await addButton.click();
  await addButton.click();
  await expect(page.getByText("You're doing that a little too quickly. Please wait 10 minutes and try again.")).toHaveCount(1);
  await expect(page.getByText('Rate limit exceeded')).toHaveCount(0);
});

test('guest can complete the guarded checkout journey', async ({ page }) => {
  let mockVerificationCalls = 0;
  let guestOrderPayload: any;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/v1/guest/payment/verify')) mockVerificationCalls++;
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/guest/orders')) guestOrderPayload = request.postDataJSON();
  });
  await page.goto('/p/led-work-light');
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  await page.goto('/cart');
  await expect(page.getByText(product.name).first()).toBeVisible();
  await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
  await page.getByLabel('Full Name *').fill('A Customer');
  await page.getByLabel(/Email address/).fill('guest@example.com');
  await page.getByLabel('Address Line 1 *').fill('10 Market Road');
  await page.getByLabel('City *').fill('Faridabad');
  await page.getByLabel('State *').fill('Haryana');
  await page.getByLabel('Pincode *').fill('121003');
  await page.getByLabel('Phone *').fill('9999999999');
  await page.getByRole('button', { name: /Continue to Review/ }).click();
  await expect(page.getByText('Payment Method')).toBeVisible();
  await page.locator('label').filter({ hasText: 'Pay in full online' }).click();
  await page.getByRole('button', { name: /Pay ₹1,428.90/ }).click();
  await expect(page.getByRole('heading', { name: 'Order Placed Successfully!' })).toBeVisible();
  await expect(page.getByText('ORD-10001', { exact: true })).toBeVisible();
  await expect.poll(() => mockVerificationCalls).toBe(1);
  expect(guestOrderPayload.shipping_address.email).toBe('guest@example.com');
});

test('guest tracking shows the simplified Shipmozo status', async ({ page }) => {
  await page.goto('/track');
  await page.getByLabel('Order Number *').fill('ORD-10001');
  await page.getByLabel('Phone Number *').fill('9999999999');
  await page.getByRole('button', { name: 'Track Order' }).click();
  await expect(page.getByText('AWB123')).toBeVisible();
  await expect(page.getByText('Test Courier')).toBeVisible();
  await expect(page.getByTestId('guest-tracking-step-out_for_delivery').locator('.bg-green-500')).toBeVisible();
  await expect(page.getByText('Confirmed')).toHaveCount(0);
  await expect(page.getByText('Courier Assigned')).toHaveCount(0);
  await expect(page.getByText('Shipped', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/This is a simplified order status/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'View detailed tracking on Shipmozo →' })).toHaveAttribute('href', 'https://panel.shipmozo.com/track-order?uid=pub-test&awb=AWB123');
});

test('signed-in order history links to Shipmozo tracking', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  await page.goto('/orders');
  await page.getByRole('button', { name: /Details/ }).click();
  await expect(page.getByText('Tracking: AWB-SIGNED-1')).toBeVisible();
  await expect(page.getByRole('link', { name: 'View Shipmozo tracking →' })).toHaveAttribute('href', 'https://panel.shipmozo.com/track-order?uid=pub-test&awb=AWB-SIGNED-1');
});

test('order detail shows only the three simplified customer states', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  await page.route('**/api/v1/orders/order-tracking', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    id: 'order-tracking', order_number: 'ORD-TRACK-1', status: 'processing', payment_status: 'paid', payment_plan: 'partial', total: 64800, advance_amount: 13000, cod_amount: 51800,
    items: [{ product_id: product.id, name: product.name, quantity: 1, price: 59900 }], shipping_address: { name: 'A Customer', line1: '10 Market Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999' },
  }) }));
  await page.route('**/api/v1/orders/order-tracking/tracking', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    customer_status: 'order_placed', awb: '14519145958101', courier: 'Delhivery Surface 0.5Kg', tracking_url: 'https://panel.shipmozo.com/track-order?uid=pub-test&awb=14519145958101', last_updated: '2026-11-30T14:30:40Z',
  }) }));
  await page.route('**/api/v1/orders/order-tracking/return', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"none"}' }));

  await page.goto('/orders/order-tracking');
  await expect(page.getByTestId('tracking-step-order_placed').locator('.bg-green-500')).toBeVisible();
  await expect(page.getByTestId('tracking-step-out_for_delivery')).toBeVisible();
  await expect(page.getByTestId('tracking-step-delivered')).toBeVisible();
  await expect(page.getByTestId('tracking-step-confirmed')).toHaveCount(0);
  await expect(page.getByTestId('tracking-step-courier_assigned')).toHaveCount(0);
  await expect(page.getByTestId('tracking-step-shipped')).toHaveCount(0);
  await expect(page.getByText(/This is a simplified order status/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'View detailed tracking on Shipmozo →' })).toHaveAttribute('href', 'https://panel.shipmozo.com/track-order?uid=pub-test&awb=14519145958101');
});

test('guest can securely request a return from local order history', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('guest_orders', JSON.stringify([{
    order_id: 'guest-delivered', order_number: 'ORD-GUEST-1', phone: '9999999999', guest_token: 'guest-secret', total: 129900, created_at: new Date().toISOString(),
  }])));
  await page.route('**/api/v1/guest/orders/track**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    order_id: 'guest-delivered', order_number: 'ORD-GUEST-1', status: 'delivered', payment_status: 'paid', payment_plan: 'full', cod_collected: false,
    total: 129900, advance_amount: 129900, cod_amount: 0, created_at: new Date().toISOString(), delivered_at: new Date().toISOString(),
    items: [{ product_id: product.id, name: product.name, quantity: 1, price: product.price }], tracking: null,
  }) }));
  let returnPayload: any;
  await page.route('**/api/v1/guest/orders/guest-delivered/return', async (route) => {
    returnPayload = route.request().postDataJSON();
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ return_request: { id: 'return-guest', status: 'requested' } }) });
  });
  await page.goto('/track');
  await page.getByRole('button', { name: /ORD-GUEST-1/ }).click();
  await expect(page.getByRole('button', { name: 'Download invoice' })).toBeVisible();
  await page.getByRole('button', { name: 'Request return' }).click();
  await page.locator('textarea').fill('Product arrived damaged');
  await page.getByRole('button', { name: 'Submit return' }).click();
  await expect.poll(() => returnPayload?.guest_token).toBe('guest-secret');
  expect(returnPayload.items[0]).toMatchObject({ product_id: product.id, qty: 1, reason: 'Product arrived damaged' });
});

test('guest customers cannot cancel orders from local history', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('guest_orders', JSON.stringify([{
    order_id: 'guest-confirmed', order_number: 'ORD-GUEST-2', phone: '9999999999', guest_token: 'guest-secret-2', total: 129900, created_at: new Date().toISOString(),
  }])));
  await page.route('**/api/v1/guest/orders/track**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    order_id: 'guest-confirmed', order_number: 'ORD-GUEST-2', status: 'confirmed', payment_status: 'paid', payment_plan: 'full',
    total: 129900, advance_amount: 129900, cod_amount: 0, created_at: new Date().toISOString(), items: [{ product_id: product.id, name: product.name, quantity: 1, price: product.price }], tracking: null,
  }) }));
  const cancelRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/guest/orders/guest-confirmed/cancel')) cancelRequests.push(request.url());
  });
  await page.goto('/track');
  await page.getByRole('button', { name: /ORD-GUEST-2/ }).click();
  await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
  expect(cancelRequests).toHaveLength(0);
});

test('signed-in customers cannot cancel orders', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  await page.goto('/orders/order-1');
  await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
});

test('contact form submits and clears successfully', async ({ page }) => {
  await page.goto('/contact');
  await expect(page.getByText(/GSTIN:/)).toHaveCount(0);
  await page.getByLabel('Name *').fill('A Customer');
  await page.getByLabel('Email *').fill('customer@example.com');
  await page.getByLabel('Subject *').fill('Product question');
  await page.getByLabel('Message *').fill('Please confirm whether this product includes a power cable.');
  await page.getByRole('button', { name: /Send Message/ }).click();
  await expect(page.getByLabel('Message *')).toHaveValue('');
});


test('Google sign-in establishes a customer session', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBe('customer-token');
});

test('logged-in account navigation exposes saved addresses while guest account routes to login', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Open account menu' })).toHaveCount(0);
  await expect(page.locator('a').filter({ hasText: 'Account' }).last()).toHaveAttribute('href', '/login');

  await page.evaluate(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Open account menu' }).click();
  await expect(page.getByRole('link', { name: 'My Account' })).toHaveAttribute('href', '/account');
  await expect(page.getByRole('link', { name: 'Saved Addresses' })).toHaveAttribute('href', '/account#saved-addresses');
  await expect(page.locator('a').filter({ hasText: 'Account' }).last()).toHaveAttribute('href', '/account');
  await page.getByRole('link', { name: 'Saved Addresses' }).click();
  await expect(page.getByRole('heading', { name: 'Saved Addresses' })).toBeVisible();
});

test('signed-in customer can save and open a wishlist item', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  await page.goto('/products');
  await page.getByRole('button', { name: `Save ${product.name} to wishlist` }).click();
  await page.goto('/wishlist');
  await expect(page.getByText(product.name).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Add to Cart/ }).first()).toBeVisible();
});

test('signed-in customer can add a validated address', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '' }));
  });
  await page.goto('/account');
  await page.getByRole('button', { name: 'Add New' }).click();
  await page.getByLabel('Full Name *').fill('A Customer');
  await page.getByLabel('Address Line 1 *').fill('10 Market Road');
  await page.getByLabel('City *').fill('Faridabad');
  await page.getByLabel('State *').fill('Haryana');
  await page.getByLabel('Pincode *').fill('121003');
  await page.getByLabel('Phone *').fill('9999999999');
  await page.getByRole('button', { name: 'Add Address' }).click();
  await expect(page.getByText('10 Market Road')).toBeVisible();
});

test('profile enforces a maximum of three saved addresses', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  const addresses = [1, 2, 3].map((number) => ({
    id: `address-${number}`, name: `Address ${number}`, line1: `${number} Market Road`, city: 'Faridabad', state: 'Haryana', pincode: `12100${number}`, phone: `999999999${number}`, is_default: number === 1,
  }));
  await page.route('**/api/v1/user/addresses', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ addresses }) }));
  await page.goto('/account');
  await expect(page.getByText('3/3 saved')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add New' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Address 1 address' })).toBeVisible();
});

test('profile edits a saved address', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  const address = { id: 'home', name: 'Home', line1: '1 Old Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999', is_default: true };
  let updatePayload: any;
  await page.route('**/api/v1/user/addresses**', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ addresses: [address] }) });
    if (route.request().method() === 'PUT') {
      updatePayload = route.request().postDataJSON();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'Address updated' }) });
    }
    return route.continue();
  });
  await page.goto('/account#saved-addresses');
  await page.getByRole('button', { name: 'Edit Home address' }).click();
  await page.getByLabel('Address Line 1 *').fill('11 Updated Road');
  await page.getByRole('button', { name: 'Update' }).click();
  await expect.poll(() => updatePayload?.line1).toBe('11 Updated Road');
  await expect(page.getByText('11 Updated Road')).toBeVisible();
});

test('delivered customer can submit a return request', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  await page.goto('/orders/order-delivered');
  await page.getByRole('button', { name: 'Request Return' }).click();
  await page.getByRole('checkbox').check();
  await page.getByPlaceholder('Tell us why you\'d like to return...').fill('The housing arrived damaged.');
  await page.getByRole('button', { name: 'Submit Return Request' }).click();
  await expect(page.getByText('Return requested')).toBeVisible();
});

test('purchase event fires after a successful checkout', async ({ page }) => {
  // trackPurchase guards on sessionStorage; assert the guard key is written for the order.
  await page.goto('/p/led-work-light');
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  await page.goto('/cart');
  await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
  await page.getByLabel('Full Name *').fill('A Customer');
  await page.getByLabel('Address Line 1 *').fill('10 Market Road');
  await page.getByLabel('City *').fill('Faridabad');
  await page.getByLabel('State *').fill('Haryana');
  await page.getByLabel('Pincode *').fill('121003');
  await page.getByLabel('Phone *').fill('9999999999');
  await page.getByRole('button', { name: /Continue to Review/ }).click();
  await page.locator('label').filter({ hasText: 'Pay in full online' }).click();
  await page.getByRole('button', { name: /Pay ₹1,428.90/ }).click();
  await expect(page.getByRole('heading', { name: 'Order Placed Successfully!' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('purchase_tracked_order-guest-1'))).toBe('1');
});

test('coupon applied in the cart carries into checkout', async ({ page }) => {
  const validations: number[] = [];
  await page.route('**/api/v1/coupons/validate', async (route) => {
    validations.push(route.request().postDataJSON().subtotal);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ valid: true, discount: 10000 }) });
  });
  await page.goto('/p/led-work-light');
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  await page.goto('/cart');
  await page.getByPlaceholder('Enter code').fill('save100');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('Saving ₹100')).toBeVisible();
  await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
  await page.getByLabel('Full Name *').fill('A Customer');
  await page.getByLabel('Address Line 1 *').fill('10 Market Road');
  await page.getByLabel('City *').fill('Faridabad');
  await page.getByLabel('State *').fill('Haryana');
  await page.getByLabel('Pincode *').fill('121003');
  await page.getByLabel('Phone *').fill('9999999999');
  await page.getByRole('button', { name: /Continue to Review/ }).click();
  await page.locator('label').filter({ hasText: 'Pay in full online' }).click();
  // Coupon is already applied on the review step, and the discount line is shown.
  await expect(page.getByText('SAVE100').first()).toBeVisible();
  await expect(page.getByText('Discount (SAVE100)')).toBeVisible();
  await expect(page.getByRole('button', { name: /Pay ₹1,318.90/ })).toBeVisible();
  expect(validations.length).toBeGreaterThanOrEqual(2);
});

test('signed-in checkout prefills the default saved address', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999', email: 'customer@example.com' }));
  });
  await page.route('**/api/v1/user/addresses', async (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ addresses: [
    { id: 'address-2', name: 'Office', line1: '5 Industrial Area', city: 'Gurugram', state: 'Haryana', pincode: '122001', phone: '8888888888', is_default: false },
    { id: 'address-1', name: 'A Customer', line1: '10 Market Road', line2: 'Sector 7', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999', is_default: true },
  ] }) }));
  await page.route('**/api/v1/cart', async (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cart: { items: [{ product_id: product.id, name: product.name, price: product.price, quantity: 1, stock: 4, available: true, advance_percent: 20 }] }, total: product.price }) }));
  await page.goto('/checkout');
  const confirmation = page.getByTestId('selected-address-confirmation');
  await expect(confirmation).toContainText('A Customer · 9999999999');
  await expect(confirmation).toContainText('10 Market Road, Sector 7, Faridabad, Haryana - 121003');
  await expect(confirmation).toContainText('customer@example.com');
  await expect(page.getByLabel('Full Name *')).toHaveCount(0);
  await page.getByRole('button', { name: 'Deliver to Office' }).click();
  await expect(confirmation).toContainText('Office · 8888888888');
  await expect(confirmation).toContainText('5 Industrial Area, Gurugram, Haryana - 122001');
  await expect(confirmation).toContainText('customer@example.com');
  await expect(page.getByRole('link', { name: 'Manage addresses' })).toHaveAttribute('href', '/account#saved-addresses');
});

test('logged-in checkout only selects saved addresses while management stays in My Account', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999', email: 'customer@example.com' }));
  });
  const addresses = [
    { id: 'home', name: 'Home', line1: '1 Home Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999', is_default: true },
    { id: 'office', name: 'Office', line1: '2 Office Road', city: 'Gurugram', state: 'Haryana', pincode: '122001', phone: '8888888888', is_default: false },
  ];
  await page.route('**/api/v1/user/addresses**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ addresses }) }));
  await page.route('**/api/v1/cart', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cart: { items: [{ product_id: product.id, name: product.name, price: product.price, quantity: 1, stock: 4, available: true }] }, total: product.price }) }));
  await page.route('**/api/v1/shipping/serviceability/122001**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ pincode: '122001', serviceable: true, cod_available: true, estimated_days: 3 }) }));

  await page.goto('/checkout');
  await expect(page.getByRole('button', { name: /Edit .* address/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '+ Add new' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Save (new|changes)/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Manage addresses' })).toHaveAttribute('href', '/account#saved-addresses');
  await page.getByRole('button', { name: 'Deliver to Office' }).click();
  await expect(page.getByTestId('selected-address-confirmation')).toContainText('2 Office Road');
  await page.getByRole('button', { name: 'Confirm Address & Continue' }).click();
  await expect(page.getByText('Payment Method')).toBeVisible();
});

test('cancelled order with a pending refund never shows payment due', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  const cancelled = { id: 'order-cancelled', order_number: 'ORD-50001', status: 'cancelled', payment_status: 'refund_pending', payment_plan: 'partial', total: 129900, advance_amount: 26000, cod_amount: 103900, refund_requested_amount: 26000, cancel_reason: 'Cancelled by customer', created_at: '2026-11-14T10:00:00Z', items: [{ product_id: product.id, name: product.name, quantity: 1, price: product.price }], shipping_address: { name: 'A Customer', line1: '10 Market Road', city: 'Faridabad', state: 'Haryana', pincode: '121003', phone: '9999999999' } };
  await page.route('**/api/v1/orders', async (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orders: [cancelled] }) }));
  await page.route('**/api/v1/orders/order-cancelled', async (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cancelled) }));
  await page.route('**/api/v1/orders/order-cancelled/tracking', async (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"none"}' }));
  await page.route('**/api/v1/orders/order-cancelled/return', async (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"none"}' }));
  await page.goto('/orders');
  await expect(page.getByText('Refund in progress')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete Payment' })).toHaveCount(0);
  await page.goto('/orders/order-cancelled');
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
  await expect(page.getByText('Refund in Progress')).toBeVisible();
  await expect(page.getByText('Online Payment Due')).toHaveCount(0);
  await expect(page.getByText('COD Due')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Complete Payment' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
});

test('rejected return does not block a new return request', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
  });
  await page.route('**/api/v1/orders/order-delivered/return', async (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ return_request: { id: 'return-old', order_id: 'order-delivered', status: 'rejected', type: 'return', admin_note: 'Outside policy' } }) });
    }
    return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'return quantity for product product-1 exceeds remaining returnable quantity of 1' }) });
  });
  await page.goto('/orders/order-delivered');
  await expect(page.getByText('Return rejected')).toBeVisible();
  await page.getByRole('button', { name: 'Request Return' }).click();
  await page.getByRole('checkbox').check();
  await page.getByPlaceholder('Tell us why you\'d like to return...').fill('Second attempt');
  await page.getByRole('button', { name: 'Submit Return Request' }).click();
  // Backend reason is surfaced verbatim instead of a generic failure.
  await expect(page.getByText(/exceeds remaining returnable quantity/)).toBeVisible();
});

test('payment setup failure releases the placed order and allows retry', async ({ page }) => {
  let orderCreates = 0;
  let abandons = 0;
  const idempotencyKeys: string[] = [];
  await page.route('**/api/v1/guest/orders', async (route) => {
    orderCreates++;
    idempotencyKeys.push(route.request().headers()['idempotency-key']);
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ order: { id: `order-guest-${orderCreates}`, order_number: `ORD-1000${orderCreates}`, total: 129900, advance_amount: 129900, cod_amount: 0 }, guest_token: 'guest-token' }) });
  });
  await page.route('**/api/v1/guest/payment/create', async (route) => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Payment gateway is temporarily unavailable. Please try again.' }) }));
  await page.route('**/api/v1/guest/orders/*/abandon', async (route) => {
    abandons++;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ paid: false, abandoned: true }) });
  });
  await page.goto('/p/led-work-light');
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  await page.goto('/cart');
  await page.getByRole('button', { name: /Proceed to Checkout/ }).click();
  await page.getByLabel('Full Name *').fill('A Customer');
  await page.getByLabel('Address Line 1 *').fill('10 Market Road');
  await page.getByLabel('City *').fill('Faridabad');
  await page.getByLabel('State *').fill('Haryana');
  await page.getByLabel('Pincode *').fill('121003');
  await page.getByLabel('Phone *').fill('9999999999');
  await page.getByRole('button', { name: /Continue to Review/ }).click();
  await page.locator('label').filter({ hasText: 'Pay in full online' }).click();
  await page.getByRole('button', { name: /Pay ₹1,428.90/ }).click();
  await expect(page.getByText('Payments are temporarily unavailable. Please try again shortly.')).toBeVisible();
  await expect.poll(() => abandons).toBe(1);
  // Cart is intact and the customer can retry; the retry uses a fresh key.
  await expect(page.getByRole('button', { name: /Pay ₹1,428.90/ })).toBeVisible();
  await page.getByRole('button', { name: /Pay ₹1,428.90/ }).click();
  await expect.poll(() => orderCreates).toBe(2);
  expect(idempotencyKeys[0]).not.toBe(idempotencyKeys[1]);
  await expect.poll(() => abandons).toBe(2);
});

test('pending order can complete a Razorpay retry', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer', phone: '9999999999' }));
    (window as any).Razorpay = function Razorpay(options: any) {
      return { open: () => options.handler({ razorpay_order_id: 'order_gateway_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'signature_1' }) };
    };
  });
  await page.goto('/orders/order-pending');
  await expect(page.getByText('Online Payment Due')).toBeVisible();
  await page.getByRole('button', { name: 'Complete Payment' }).click();
  await expect(page.getByText('Paid Online')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete Payment' })).toHaveCount(0);
});

test('checkout stops when delivery cannot be confirmed', async ({ page }) => {
  await page.route('**/api/v1/shipping/serviceability/900001', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ pincode: '900001', serviceable: false, source: 'unavailable' }) }));
  await page.goto('/p/led-work-light');
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  await page.goto('/checkout');
  await page.getByLabel('Full Name *').fill('A Customer');
  await page.getByLabel('Address Line 1 *').fill('10 Market Road');
  await page.getByLabel('City *').fill('Faridabad');
  await page.getByLabel('State *').fill('Haryana');
  await page.getByLabel('Pincode *').fill('900001');
  await page.getByLabel('Phone *').fill('9999999999');
  await page.getByRole('button', { name: /Continue to Review/ }).click();
  await expect(page.getByText('Payment Method')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Continue to Review/ })).toBeVisible();
});

test('expired customer session returns to login', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('token', 'expired-token');
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', name: 'A Customer' }));
  });
  await page.route('**/api/v1/user', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Invalid or expired token' }) }));
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login\?redirect=%2Faccount/);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBeNull();
});

test('missing product deep link shows a recoverable state', async ({ page }) => {
  await page.route('**/api/v1/products/missing-product', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Product not found' }) }));
  await page.goto('/p/missing-product');
  await expect(page.getByRole('heading', { name: 'Product not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Return to catalog' })).toBeVisible();
});


test('variant product requires and preserves an explicit option', async ({ page }) => {
  const variantProduct = {
    ...product,
    id: 'product-variant',
    slug: 'cable-roll',
    name: 'Copper Cable Roll',
    price: 80000,
    stock: 10,
    variants: [
      { id: 'variant-10m', name: 'Length', value: '10 metre', price: 95000, stock: 3 },
      { id: 'variant-20m', name: 'Length', value: '20 metre', price: 170000, stock: 2 },
    ],
  };
  await page.route('**/api/v1/products/cable-roll', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(variantProduct) }));
  await page.route('**/api/v1/products/product-variant', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(variantProduct) }));
  await page.goto('/p/cable-roll');
  await expect(page.getByRole('button', { name: 'Choose Option' }).first()).toBeDisabled();
  await page.getByRole('button', { name: /Length: 10 metre/ }).click();
  await expect(page.getByText('₹950').first()).toBeVisible();
  await page.getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/cart');
  await expect(page.getByText('Option: Length: 10 metre')).toBeVisible();
  await expect(page.getByText('₹950 per unit')).toBeVisible();
});