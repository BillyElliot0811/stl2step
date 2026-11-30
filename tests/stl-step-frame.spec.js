// @ts-check
const { test, expect } = require('@playwright/test');

test.describe('Khung xem trước STEP cạnh STL (ROADMAP mục 4)', () => {
  test('Hiển thị #stepCanvas và #stepMessage cạnh #modelCanvas trong cùng .viewport (1366x768)', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');

    const modelCanvas = page.locator('#modelCanvas');
    const stepCanvas = page.locator('#stepCanvas');
    const stepMessage = page.locator('#stepMessage');

    // Assert #stepCanvas và #stepMessage tồn tại và hiển thị
    await expect(stepCanvas).toBeAttached({ timeout: 15000 });
    await expect(stepCanvas).toBeVisible();
    await expect(stepMessage).toBeAttached();
    await expect(stepMessage).toBeVisible();

    // Assert #modelCanvas vẫn có id và thuộc tính data-render-mode
    await expect(modelCanvas).toHaveAttribute('id', 'modelCanvas');
    await expect(modelCanvas).toHaveAttribute('data-render-mode', /.+/);

    // Assert #stepCanvas nằm cạnh #modelCanvas trong cùng phần tử cha (.viewport)
    const sameParent = await page.evaluate(() => {
      const m = document.getElementById('modelCanvas');
      const s = document.getElementById('stepCanvas');
      return Boolean(m && s && m.parentElement && m.parentElement === s.parentElement && m.parentElement.classList.contains('viewport'));
    });
    expect(sameParent).toBe(true);

    // Với viewport 1366x768, assert chiều rộng #stepCanvas xấp xỉ bằng #modelCanvas (chênh lệch dưới 5 px)
    const modelBox = await modelCanvas.boundingBox();
    const stepBox = await stepCanvas.boundingBox();
    expect(modelBox).not.toBeNull();
    expect(stepBox).not.toBeNull();
    expect(Math.abs(modelBox.width - stepBox.width)).toBeLessThan(5);

    // Kiểm tra #stepCanvas nằm cùng hàng (cùng y) và nằm bên phải #modelCanvas
    expect(Math.abs(modelBox.y - stepBox.y)).toBeLessThan(5);
    expect(stepBox.x).toBeGreaterThanOrEqual(modelBox.x + modelBox.width - 5);
  });

  test('Trên màn hình nhỏ (600x900), .viewport.dual xếp dọc (#stepCanvas nằm dưới #modelCanvas)', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 900 });
    await page.goto('/');

    const modelCanvas = page.locator('#modelCanvas');
    const stepCanvas = page.locator('#stepCanvas');
    const stepMessage = page.locator('#stepMessage');

    await expect(modelCanvas).toBeVisible({ timeout: 15000 });
    await expect(stepCanvas).toBeVisible();
    await expect(stepMessage).toBeVisible();

    const modelBox = await modelCanvas.boundingBox();
    const stepBox = await stepCanvas.boundingBox();
    expect(modelBox).not.toBeNull();
    expect(stepBox).not.toBeNull();

    // Assert xếp dọc: STEP nằm dưới STL
    expect(stepBox.y).toBeGreaterThan(modelBox.y + modelBox.height - 5);
    // Cả hai khung có cùng chiều rộng và căn thẳng cột
    expect(Math.abs(modelBox.width - stepBox.width)).toBeLessThan(5);
    expect(Math.abs(modelBox.x - stepBox.x)).toBeLessThan(5);

    // Không tràn ngang
    const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasHorizontalOverflow).toBe(false);
  });
});
