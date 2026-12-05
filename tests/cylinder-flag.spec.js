// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');

/**
 * Đăng ký bộ lắng nghe lỗi console và pageerror trước khi điều hướng.
 * @param {import('@playwright/test').Page} page
 */
function captureErrors(page) {
  /** @type {string[]} */
  const consoleErrors = [];
  /** @type {string[]} */
  const pageErrors = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return { consoleErrors, pageErrors };
}

/**
 * Mở trang với cờ opt-in ?recoverCylinders=1, nạp file STL và chạy chuyển đổi.
 * @param {import('@playwright/test').Page} page
 * @param {string} filename
 */
async function uploadAndConvertWithFlag(page, filename) {
  const filePath = path.join(FIXTURES_DIR, filename);
  await page.goto('/?recoverCylinders=1');

  await page.setInputFiles('#file', filePath);
  const goBtn = page.locator('#go');
  await expect(goBtn).toBeEnabled({ timeout: 10000 });
  await goBtn.click();
}

/**
 * Chờ quá trình chuyển đổi hoàn tất (có link tải STEP hoặc báo lỗi).
 * @param {import('@playwright/test').Page} page
 * @param {number} [timeout]
 */
async function waitForConversionFinish(page, timeout = 120000) {
  await page.waitForFunction(() => {
    const downloadBox = document.getElementById('downloadBox');
    const dl = document.getElementById('dl');
    const statusBox = document.getElementById('statusBox');
    if (downloadBox && !downloadBox.hidden && dl && dl.getAttribute('href')) return 'done';
    if (statusBox && statusBox.dataset.tone === 'error') return 'error';
    return false;
  }, null, { timeout });
}

/**
 * Đọc nội dung văn bản của file STEP từ liên kết tải #dl.
 * @param {import('@playwright/test').Page} page
 */
async function readExportedStep(page) {
  return await page.evaluate(async () => {
    const a = /** @type {HTMLAnchorElement|null} */ (document.getElementById('dl'));
    if (!a || !a.href) return null;
    const res = await fetch(a.href);
    return await res.text();
  });
}

test.describe('Kiểm thử cờ opt-in ?recoverCylinders=1', () => {
  test('cube.stl với ?recoverCylinders=1 cho 1 solid hợp lệ, thể tích STEP lệch <= 0.3% và không lỗi console/page', async ({ page }) => {
    const { consoleErrors, pageErrors } = captureErrors(page);

    await uploadAndConvertWithFlag(page, 'cube.stl');
    await waitForConversionFinish(page);

    await expect(page.locator('#statusBox')).toHaveAttribute('data-tone', 'success');
    await expect(page.locator('#log')).toContainText('1 khối kín (solid)');

    const stepContent = await readExportedStep(page);
    expect(stepContent).toBeTruthy();
    expect(stepContent).toContain('ISO-10303-21');

    const solidMatches = stepContent.match(/MANIFOLD_SOLID_BREP\s*\(/g) || [];
    expect(solidMatches.length).toBe(1);

    await page.waitForFunction(() => {
      const canvas = document.getElementById('stepCanvas');
      return Boolean(canvas && Number(canvas.dataset.triangles || '0') > 0);
    }, null, { timeout: 30000 });
    await expect(page.locator('#stepMessage')).toBeHidden({ timeout: 15000 });

    const stepStats = await page.locator('#stepCanvas').evaluate((el) => ({
      triangles: Number(el.dataset.triangles || '0'),
      volume: Number(el.dataset.volume || '0'),
    }));
    expect(stepStats.triangles).toBeGreaterThan(0);
    expect(stepStats.volume).toBeGreaterThan(0);

    const expectedVolume = 1000;
    const relDiff = Math.abs(stepStats.volume - expectedVolume) / expectedVolume;
    expect(relDiff).toBeLessThanOrEqual(0.003);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('cylinder_30x6.stl với ?recoverCylinders=1 cho 1 solid, đúng 1 CYLINDRICAL_SURFACE và không lỗi console/page', async ({ page }) => {
    const { consoleErrors, pageErrors } = captureErrors(page);

    await uploadAndConvertWithFlag(page, 'cylinder_30x6.stl');
    await waitForConversionFinish(page);

    await expect(page.locator('#statusBox')).toHaveAttribute('data-tone', 'success');
    await expect(page.locator('#log')).toContainText('1 khối kín (solid)');

    const stepContent = await readExportedStep(page);
    expect(stepContent).toBeTruthy();
    expect(stepContent).toContain('ISO-10303-21');

    const solidMatches = stepContent.match(/MANIFOLD_SOLID_BREP\s*\(/g) || [];
    const cylMatches = stepContent.match(/CYLINDRICAL_SURFACE\s*\(/g) || [];
    expect(solidMatches.length).toBe(1);
    expect(cylMatches.length).toBe(1);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
