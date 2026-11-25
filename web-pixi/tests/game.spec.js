import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});

test('start screen, manual input, and idle resize work before camera permission', async ({ page }) => {
  await page.addInitScript(() => {
    window.cameraRequests = 0;
    window.gameNotes = [];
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
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = create.call(this);
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (...args) => {
        window.gameNotes.push(oscillator.type);
        start(...args);
      };
      return oscillator;
    };
  });
  await page.goto('/?debug=1');
  const fly = page.getByRole('button', { name: 'Fly', exact: true });
  const enable = page.getByRole('button', { name: 'Enable blink controls' });
  await expect(page).toHaveTitle('Blinky Bird');
  await expect(page.getByRole('heading', { name: 'Blinky Bird' })).toBeVisible();
  await expect(fly).toBeVisible();
  await expect(enable).toBeVisible();
  await expect(page.locator('.camera-tools')).toBeHidden();
  const canvasSize = () => page.locator('#game-canvas').evaluate(canvas => [
    canvas.clientWidth, canvas.clientHeight, canvas.width, canvas.height,
  ]);
  expect(await canvasSize()).toEqual([390, 844, 1170, 2532]);

  await page.touchscreen.tap(32, 350);
  await expect(fly).toBeHidden();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(enable).toBeHidden();
  expect(await page.evaluate(() => window.gameNotes)).toEqual(['sine', 'sine', 'triangle']);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(canvasSize).toEqual([844, 390, 2532, 1170]);
  await page.evaluate(() => window.changeDisplayScale(2));
  await expect.poll(canvasSize).toEqual([844, 390, 1688, 780]);

  await page.evaluate(() => window.triggerJump());
  await expect(fly).toBeVisible();
  await expect(enable).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expect(fly).toBeHidden();
  expect(await page.evaluate(() => window.cameraRequests)).toBe(0);

  await page.goto('/?camera=off');
  await expect(fly).toBeVisible();
  await expect(enable).toBeHidden();
});
