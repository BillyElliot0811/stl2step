// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');

/**
 * Tính thể tích có dấu (mm^3) của lưới STL nhị phân hoặc ASCII.
 * @param {Buffer} buf
 * @returns {number}
 */
function computeStlVolume(buf) {
  const isAscii = buf.slice(0, 5).toString('ascii') === 'solid' && buf.toString('utf8', 0, Math.min(buf.length, 4096)).includes('facet');
  let volume = 0;
  if (!isAscii && buf.length >= 84) {
    const count = buf.readUInt32LE(80);
    if (84 + count * 50 <= buf.length) {
      for (let i = 0; i < count; i++) {
        const off = 84 + i * 50 + 12;
        const x0 = buf.readFloatLE(off), y0 = buf.readFloatLE(off + 4), z0 = buf.readFloatLE(off + 8);
        const x1 = buf.readFloatLE(off + 12), y1 = buf.readFloatLE(off + 16), z1 = buf.readFloatLE(off + 20);
        const x2 = buf.readFloatLE(off + 24), y2 = buf.readFloatLE(off + 28), z2 = buf.readFloatLE(off + 32);
        volume += (x0 * (y1 * z2 - z1 * y2) - y0 * (x1 * z2 - z1 * x2) + z0 * (x1 * y2 - y1 * x2)) / 6;
      }
      return Math.abs(volume);
    }
  }
  const text = buf.toString('utf8');
  const verts = [];
  const re = /vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    verts.push([Number(m[1]), Number(m[2]), Number(m[3])]);
    if (verts.length === 3) {
      const [a, b, c] = verts;
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      verts.length = 0;
    }
  }
  return Math.abs(volume);
}

test.describe('Render STEP vào #stepCanvas (ROADMAP mục 4b)', () => {
  test('Sau khi chuyển cube.stl, #stepCanvas hiển thị mô hình STEP đúng số tam giác, pixel > 1% và sai số thể tích <= 0.3%', async ({ page }) => {
    const cubePath = path.join(FIXTURES_DIR, 'cube.stl');
    const stlVolume = computeStlVolume(fs.readFileSync(cubePath));
    expect(stlVolume).toBeGreaterThan(0);

    await page.setViewportSize({ width: 1366, height: 768 });
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.log('[browser error]', msg.text());
    });
    page.on('pageerror', (err) => console.log('[pageerror]', err.message));
    await page.goto('/');

    await page.setInputFiles('#file', cubePath);
    const goBtn = page.locator('#go');
    await expect(goBtn).toBeEnabled({ timeout: 10000 });
    await goBtn.click();

    await page.waitForFunction(() => {
      const downloadBox = document.getElementById('downloadBox');
      const dl = document.getElementById('dl');
      const statusBox = document.getElementById('statusBox');
      if (downloadBox && !downloadBox.hidden && dl && dl.getAttribute('href')) return 'done';
      if (statusBox && statusBox.dataset.tone === 'error') return 'error';
      return false;
    }, null, { timeout: 120000 });

    const statusTone = await page.locator('#statusBox').getAttribute('data-tone');
    expect(statusTone).toBe('success');

    // Chờ #stepMessage ẩn và #stepCanvas có data-triangles > 0
    const stepCanvas = page.locator('#stepCanvas');
    const stepMessage = page.locator('#stepMessage');
    await expect(stepMessage).toBeHidden({ timeout: 10000 });

    const stepStats = await stepCanvas.evaluate((el) => ({
      triangles: Number(el.dataset.triangles || '0'),
      volume: Number(el.dataset.volume || '0'),
    }));
    expect(stepStats.triangles).toBeGreaterThan(0);
    expect(stepStats.volume).toBeGreaterThan(0);

    const relDiff = Math.abs(stepStats.volume - stlVolume) / stlVolume;
    console.log(`📐 STL volume: ${stlVolume.toFixed(6)}, STEP tess volume: ${stepStats.volume.toFixed(6)}, relDiff: ${(relDiff * 100).toFixed(4)}%, triangles: ${stepStats.triangles}`);
    expect(relDiff).toBeLessThanOrEqual(0.003);

    // Chờ một frame vẽ xong và đo tỷ lệ pixel không phải nền trên #stepCanvas
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const pngBuffer = await stepCanvas.screenshot();
    const dataUrl = 'data:image/png;base64,' + pngBuffer.toString('base64');

    const pixelMetrics = await page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const total = c.width * c.height;
      // Màu nền thực tế tại điểm (10, 10) để tránh đường viền border-left 1px
      const bgIdx = (10 * c.width + 10) * 4;
      const bgR = data[bgIdx], bgG = data[bgIdx + 1], bgB = data[bgIdx + 2];
      let nonBg = 0;
      for (let i = 0; i < data.length; i += 4) {
        const dr = Math.abs(data[i] - bgR);
        const dg = Math.abs(data[i + 1] - bgG);
        const db = Math.abs(data[i + 2] - bgB);
        if (dr > 8 || dg > 8 || db > 8) nonBg++;
      }
      return { total, nonBg, ratio: nonBg / total };
    }, dataUrl);

    console.log(`🖼️ #stepCanvas pixels: ${pixelMetrics.nonBg}/${pixelMetrics.total} (${(pixelMetrics.ratio * 100).toFixed(2)}%) không phải nền`);
    expect(pixelMetrics.ratio).toBeGreaterThan(0.01);
  });
});
