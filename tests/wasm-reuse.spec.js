// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');

test('Tái sử dụng OpenCASCADE WASM giữa các lần chuyển đổi liên tiếp', async ({ page }) => {
  const cubePath = path.resolve(__dirname, 'fixtures', 'cube.stl');
  let wasmRequestCount = 0;

  // Đếm số request có URL kết thúc bằng 'oc.wasm'
  page.on('request', request => {
    const url = request.url();
    if (url.endsWith('oc.wasm') || url.includes('oc.wasm')) {
      wasmRequestCount++;
    }
  });

  await page.goto('/');
  await expect(page.locator('#file')).toBeAttached({ timeout: 15000 });

  // === LẦN CHUYỂN THỨ NHẤT ===
  await page.setInputFiles('#file', cubePath);
  await expect(page.locator('#go')).toBeEnabled({ timeout: 10000 });
  await page.click('#go');

  const dlLink = page.locator('#dl');
  await expect(dlLink).toBeVisible({ timeout: 120000 });
  await expect(dlLink).toHaveAttribute('href', /^blob:/);

  // === LẦN CHUYỂN THỨ HAI ===
  await page.setInputFiles('#file', cubePath);
  await expect(page.locator('#downloadBox')).toBeHidden({ timeout: 10000 });
  await expect(page.locator('#go')).toBeEnabled({ timeout: 10000 });

  const start2 = performance.now();
  await page.click('#go');

  // Đợi #dl hiện sau lần chuyển thứ hai
  await expect(dlLink).toBeVisible({ timeout: 120000 });
  await expect(dlLink).toHaveAttribute('href', /^blob:/);
  const duration2 = performance.now() - start2;

  console.log(`⏱️ Thời gian lần chuyển thứ hai: ${(duration2 / 1000).toFixed(3)}s (${duration2.toFixed(1)}ms)`);
  console.log(`📊 Số request tới oc.wasm: ${wasmRequestCount}`);

  // Assert: số request oc.wasm đúng bằng 1
  expect(wasmRequestCount).toBe(1);
});
