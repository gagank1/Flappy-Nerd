import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});

test('only camera opt-in is available on the start screen and resize preserves display density', async ({ page }) => {
  await page.addInitScript(() => {
    window.cameraRequests = 0;
    const matchMedia = window.matchMedia.bind(window);
    let resolutionQuery;
    window.matchMedia = query => {
      const result = matchMedia(query);
      if (query.startsWith('(resolution: ')) resolutionQuery = result;
      return result;
    };
    window.changeDisplayScale = scale => {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: scale });
      resolutionQuery.dispatchEvent(new Event('change'));
    };
    navigator.mediaDevices.getUserMedia = () => {
      window.cameraRequests++;
      throw new Error('Camera opened during ordinary play');
    };
  });
  await page.goto('/?debug=1');
  const fly = page.getByRole('button', { name: 'Fly', exact: true });
  const enable = page.getByRole('button', { name: 'Enable blink controls' });
  await expect(page).toHaveTitle('Blinky Bird');
  await expect(page.getByRole('heading', { name: 'Blinky Bird' })).toBeVisible();
  await expect(fly).toHaveCount(0);
  await expect(enable).toBeVisible();
  await expect(page.locator('.camera-tools')).toBeHidden();
  const canvasSize = () => page.locator('#game-canvas').evaluate(canvas => [
    canvas.clientWidth, canvas.clientHeight, canvas.width, canvas.height,
  ]);
  expect(await canvasSize()).toEqual([390, 844, 1170, 2532]);

  await page.touchscreen.tap(32, 350);
  await page.mouse.click(32, 350);
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'ready');
  expect(await page.evaluate(() => [typeof window.triggerJump, typeof window.gameInput])).toEqual(['undefined', 'undefined']);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(canvasSize).toEqual([844, 390, 2532, 1170]);
  await page.evaluate(() => window.changeDisplayScale(2));
  await expect.poll(canvasSize).toEqual([844, 390, 1688, 780]);

  expect(await page.evaluate(() => window.cameraRequests)).toBe(0);
  await page.goto('/?camera=off');
  await expect(enable).toBeVisible();
  await expect(fly).toHaveCount(0);
});
