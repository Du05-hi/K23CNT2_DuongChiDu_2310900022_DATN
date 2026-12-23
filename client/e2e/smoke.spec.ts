import { test, expect } from '@playwright/test';

test('đăng nhập admin và mở trang chính', async ({ page }) => {
  const consoleErrors: string[] = [];
  const testPassword = process.env.TEST_PASSWORD;
  if (!testPassword) throw new Error('TEST_PASSWORD phải được nạp từ server/.env.test');
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/admin@taskflow.vn/i).fill('admin@test.taskflow.local');
  await page.locator('input[type="password"]').fill(testPassword);
  await page.getByRole('button', { name: /đăng nhập\s*->/i }).click();

  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('body')).not.toBeEmpty();
  expect(consoleErrors).toEqual([]);
});

test('trang chủ hiển thị ở viewport', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toBeVisible();
});
