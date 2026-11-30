// @ts-check
const { test, expect } = require('@playwright/test');

test.describe('Khung xem trước STEP cạnh STL (ROADMAP mục 4)', () => {
  test('Hiển thị #stepCanvas và #stepMessage cạnh #modelCanvas trong cùng .viewport', async ({ page }) => {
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

    // Kiểm tra #stepCanvas nằm cạnh #modelCanvas (bên phải)
    expect(stepBox.x).toBeGreaterThanOrEqual(modelBox.x + modelBox.width - 5);
  });
});
