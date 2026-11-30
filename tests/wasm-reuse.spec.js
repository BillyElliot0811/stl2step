// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');

test.describe('Kiểm thử tái sử dụng OpenCASCADE WASM & độ bền của Worker', () => {
  const cubePath = path.resolve(__dirname, 'fixtures', 'cube.stl');
  const corruptPath = path.resolve(__dirname, 'fixtures', 'corrupt_text.stl');

  test('Tái sử dụng OpenCASCADE WASM giữa các lần chuyển đổi liên tiếp', async ({ page }) => {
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

    // Assert thời gian lần chuyển thứ hai <= 1000ms
    expect(duration2).toBeLessThanOrEqual(1000);

    // Assert: số request oc.wasm đúng bằng 1
    expect(wasmRequestCount).toBe(1);
  });

  test('Hủy giữa chừng: bấm #cancel khi đang chuyển, rồi chuyển lại thành công', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#file')).toBeAttached({ timeout: 15000 });

    // 1. Chuyển cube.stl
    await page.setInputFiles('#file', cubePath);
    await expect(page.locator('#go')).toBeEnabled({ timeout: 10000 });
    await page.click('#go');

    // Bấm #cancel khi đang chuyển
    const cancelBtn = page.locator('#cancel');
    await expect(cancelBtn).toBeVisible({ timeout: 5000 });
    await cancelBtn.click();

    // Đợi trang ổn định sau khi hủy: #cancel ẩn và #go enabled (trang không treo)
    await expect(cancelBtn).toBeHidden({ timeout: 10000 });
    const goBtn = page.locator('#go');
    await expect(goBtn).toBeEnabled({ timeout: 10000 });

    // Kiểm tra log có thông báo hủy
    await expect(page.locator('#log')).toContainText('Đã hủy tác vụ', { timeout: 10000 });

    // 2. Chuyển cube.stl lần nữa
    await page.setInputFiles('#file', cubePath);
    await expect(goBtn).toBeEnabled({ timeout: 10000 });
    await goBtn.click();

    // Assert #dl hiện
    const dlLink = page.locator('#dl');
    await expect(dlLink).toBeVisible({ timeout: 120000 });
    await expect(dlLink).toHaveAttribute('href', /^blob:/);
  });

  test('Lỗi rồi chuyển lại: corrupt_text.stl báo lỗi #errorBox, sau đó chuyển cube.stl thành công với 1 request wasm', async ({ page }) => {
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

    // 1. Chuyển tests/fixtures/corrupt_text.stl
    await page.setInputFiles('#file', corruptPath);
    await expect(page.locator('#go')).toBeEnabled({ timeout: 10000 });
    await page.click('#go');

    // Assert #errorBox hiện
    const errorBox = page.locator('#errorBox');
    await expect(errorBox).toBeVisible({ timeout: 10000 });

    // 2. Chuyển cube.stl
    await page.setInputFiles('#file', cubePath);
    await expect(errorBox).toBeHidden({ timeout: 10000 });
    const goBtn = page.locator('#go');
    await expect(goBtn).toBeEnabled({ timeout: 10000 });
    await goBtn.click();

    // Assert #dl hiện
    const dlLink = page.locator('#dl');
    await expect(dlLink).toBeVisible({ timeout: 120000 });
    await expect(dlLink).toHaveAttribute('href', /^blob:/);

    // Assert số request oc.wasm đúng 1 (instance không hỏng)
    console.log(`📊 Số request tới oc.wasm: ${wasmRequestCount}`);
    expect(wasmRequestCount).toBe(1);
  });
});
