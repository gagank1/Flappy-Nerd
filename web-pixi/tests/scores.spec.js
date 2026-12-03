import { test, expect } from '@playwright/test';
import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';

// Drive the same blink callback as the camera, and finish a flight with a known
// score. The production game has no scripted-input endpoint.
async function openGame(page) {
  await page.route('**/src/camera.ts*', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'export function bindCamera(blink) { window.testBlink = blink; }',
  }));
  await page.goto('/');
  await page.waitForFunction(() => !!window.testBlink);
  await page.evaluate(async () => {
    const { Flight } = await import('/src/flight.ts');
    const advance = Flight.prototype.advance;
    Flight.prototype.advance = function (elapsed) {
      if (this.phase === 'flying' && window.finishScore !== undefined) {
        this.phase = 'landed';
        this.score = window.finishScore;
        delete window.finishScore;
      } else advance.call(this, elapsed);
    };
  });
}
async function land(page, score) {
  await page.evaluate(score => {
    window.testBlink();
    window.finishScore = score;
    window.testBlink(); // Can advance through ground contact before the next frame.
  }, score);
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'landed');
}
async function blink(page) { await page.evaluate(() => window.testBlink()); }

test('home controls stay below the idle bird and fit on screen', async ({ page }) => {
  await page.goto('/');
  const enable = page.getByRole('button', { name: 'Enable blink controls' });
  await expect(enable).toBeVisible();
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    for (const button of [enable, page.locator('#leaderboard-open'), page.locator('#account-open')]) {
      const box = await button.boundingBox();
      expect(box.y).toBeGreaterThan(height * 0.584);
      expect(box.y + box.height + 4).toBeLessThanOrEqual(height);
    }
  }
});

test('world board loads per open, retries errors, and ignores gameplay blinks', async ({ page }) => {
  let calls = 0;
  let resume;
  const loading = new Promise(resolve => { resume = resolve; });
  await page.route('**/api/query', async route => {
    calls++;
    if (calls === 1) { await loading; return route.abort(); }
    const value = calls === 2 ? [] : [{ username: 'Wings', highScore: 12 }];
    await route.fulfill({ json: { status: 'success', value } });
  });
  await openGame(page);
  const button = page.getByRole('button', { name: 'Leaderboard', exact: true });
  await button.click();
  await expect(page.getByText('Loading…', { exact: true })).toBeVisible();
  await blink(page);
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'ready');
  resume();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No scores yet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await button.click();
  await expect(page.getByRole('row', { name: '1 Wings 12' })).toBeVisible();
  expect(calls).toBe(3);
});

test('guest invitation, discard on retry, and cancellation preserve blink gameplay', async ({ page }) => {
  await openGame(page);
  await land(page, 0);
  await expect(page.getByText('Keep your score with a passkey.')).toBeVisible();
  await page.getByRole('button', { name: 'Save this score' }).click();
  await blink(page);
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'landed');
  await page.keyboard.press('Escape');
  await blink(page);
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'ready');
  await land(page, 7);
  await expect(page.getByRole('button', { name: 'Save this score' })).toBeVisible();
  await expect(page.getByText('Keep your score with a passkey.')).toHaveCount(0);
});

const testUrl = process.env.BLINKY_TEST_CONVEX_URL;
test.describe('local Convex and WebAuthn', () => {
  test.skip(!testUrl, 'Set BLINKY_TEST_CONVEX_URL to a disposable localhost deployment.');
  async function setupPlayer(page) {
    expect(['127.0.0.1', 'localhost']).toContain(new URL(testUrl).hostname);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    } });
    await openGame(page);
  }
  async function register(page, name) {
    await page.getByLabel('New username').fill(name);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.locator('#account-dialog')).toBeHidden();
  }
  async function logout(page, name) {
    await page.getByRole('button', { name, exact: true }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.locator('#account-open')).toHaveText('Sign in / Create account');
  }
  test('claim only the current guest run, restore the account, sign in without a username, and retry a save', async ({ page }) => {
    await setupPlayer(page);
    const name = 'Pilot' + Date.now();
    await land(page, 17);
    await blink(page);
    await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'ready');
    await land(page, 4);
    await page.locator('#score-save').click();
    await register(page, name);
    await expect(page.locator('#score-message')).toHaveText('New high score!');
    await expect(page.locator('#home-best')).toBeHidden();
    await openGame(page);
    await expect(page.locator('#account-open')).toHaveText(name);
    await expect(page.locator('#home-best')).toHaveText('Personal best: 4');
    await logout(page, name);
    await expect(page.locator('#home-best')).toBeHidden();
    await land(page, 6);
    await page.locator('#score-save').click();
    await page.getByLabel('New username').fill(name.toUpperCase());
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.locator('#account-status')).toHaveText('That username is already taken.');
    await page.getByRole('button', { name: 'Sign in with passkey' }).click();
    await expect(page.locator('#score-message')).toHaveText('New high score!');
    // Public game controls after reload still use the production Flight implementation.
    await openGame(page);
    await expect(page.locator('#account-open')).toHaveText(name);
    await expect(page.locator('#home-best')).toHaveText('Personal best: 6');
    await page.route('**/api/mutation', route => route.abort());
    await land(page, 9);
    await expect(page.locator('#score-message')).toContainText('Save pending');
    await page.unroute('**/api/mutation');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('#score-message')).toHaveText('New high score!');
    await blink(page);
    await expect(page.locator('#home-best')).toHaveText('Personal best: 9');
    for (const score of [9, 3]) {
      await land(page, score);
      await expect(page.locator('#score-message')).toBeEmpty();
      await expect(page.locator('#home-best')).toBeHidden();
      await blink(page);
      await expect(page.locator('#home-best')).toHaveText('Personal best: 9');
    }
    // Another device raises the best while this tab still displays 9.
    await page.evaluate(async () => {
      const { myProfile, saveScore } = await import('/src/score-service.ts');
      await saveScore((await myProfile()).id, 15);
    });
    await land(page, 12);
    await expect(page.locator('#score-message')).toBeEmpty();
    await blink(page);
    await expect(page.locator('#home-best')).toHaveText('Personal best: 15');
    await logout(page, name);
    await land(page, 15);
    await page.locator('#score-save').click();
    await page.getByRole('button', { name: 'Sign in with passkey' }).click();
    await expect(page.locator('#account-dialog')).toBeHidden();
    await expect(page.locator('#score-message')).toBeEmpty();
  });

  test('cancelling enrollment leaves the name available and a zero-point account off the board', async ({ page }) => {
    await setupPlayer(page);
    const name = 'Rookie' + Date.now();
    await land(page, 0);
    await page.locator('#score-save').click();
    await page.evaluate(() => {
      const create = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.create = async options => {
        navigator.credentials.create = create;
        throw new DOMException('Cancelled', 'NotAllowedError');
      };
    });
    await page.getByLabel('New username').fill(name);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.locator('#account-status')).toContainText('cancelled');
    await register(page, name);
    await expect(page.locator('#score-message')).toBeEmpty();
    await blink(page);
    await expect(page.locator('#home-best')).toHaveText('Personal best: 0');
    const publicClient = new ConvexHttpClient(testUrl, { logger: false });
    const rows = await publicClient.query(api.scores.topTen, {});
    expect(rows.every(row => row.highScore > 0 && row.username !== name)).toBe(true);
  });

  test('authenticated writes keep the maximum, protect ownership, and rank ties across tenth place', async ({ browser, baseURL }) => {
    test.setTimeout(120000);
    const publicClient = new ConvexHttpClient(testUrl, { logger: false });
    await expect(publicClient.mutation(api.scores.submitScore, { score: 1 })).rejects.toThrow();
    const score = Date.now();
    let firstPlayer;
    let previous;
    const names = [];
    for (let index = 0; index < 11; index++) {
      const context = await browser.newContext({ baseURL });
      const page = await context.newPage();
      await setupPlayer(page);
      firstPlayer ??= page;
      const name = 'Rank' + score + '-' + index;
      await page.locator('#account-open').click();
      await register(page, name);
      await expect(page.locator('#account-open')).toHaveText(name);
      const id = await page.evaluate(async ({ score, previous }) => {
        const { myProfile, saveScore } = await import('/src/score-service.ts');
        const me = await myProfile();
        if (me.highScore !== 0) throw new Error('New player did not start at zero');
        if (previous) {
          let denied = false;
          try { await saveScore(previous, score + 10); } catch { denied = true; }
          if (!denied) throw new Error('Cross-account submission accepted');
        }
        await Promise.all([saveScore(me.id, score - 4), saveScore(me.id, score)]);
        return me.id;
      }, { score, previous });
      previous = id;
      names.push(name);
      if (index > 0) await context.close();
    }
    await firstPlayer.evaluate(async score => {
      const { myProfile, saveScore } = await import('/src/score-service.ts');
      const me = await myProfile();
      await saveScore(me.id, score); // A tied retry keeps the first player's place.
    }, score);
    await firstPlayer.context().close();
    const board = await publicClient.query(api.scores.topTen, {});
    expect(board).toEqual(names.slice(0, 10).map(username => ({ username, highScore: score })));
  });
});
