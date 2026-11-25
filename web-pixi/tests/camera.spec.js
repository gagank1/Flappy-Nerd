import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const { dependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('a browser canvas crop produces the same float32 tensor as Python', async ({ page }) => {
  await page.goto('/');
  const digest = await page.evaluate(async () => {
    const { eyeBoxes, prepareEye } = await import('/src/eye-crop.ts');
    const canvas = new OffscreenCanvas(179, 121);
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < image.data.length / 4; i++) {
      const x = i % canvas.width, y = Math.floor(i / canvas.width);
      image.data.set([(19 * x + 13 * y) % 256, (7 * x + 29 * y) % 256, (31 * x + 3 * y) % 256, 255], 4 * i);
    }
    ctx.putImageData(image, 0, 0);
    const [box] = eyeBoxes({ x: 89, y: 64 }, { x: 1.5, y: 64 }, canvas.width, canvas.height);
    const { input } = prepareEye(ctx.getImageData(box.x, box.y, box.width, box.height));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  });
  expect(digest).toBe('22785022c851fb7bfbc80cbc8ecf2c8a62b11dd788f098f2041e03c7d025af5f');
});

test('the first camera opt-in loads the local models and CDN runtimes and processes live frames', async ({ page, baseURL }) => {
  const assets = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (/\.(wasm|tflite|onnx)$/.test(url.pathname) && !url.searchParams.has('url')) assets.push(url);
  });
  await page.addInitScript(() => {
    window.cameraRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.cameraRequests++;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(15);
      const track = stream.getVideoTracks()[0];
      let level = 0;
      const timer = setInterval(() => {
        if (track.readyState === 'ended') { clearInterval(timer); return; }
        ctx.fillStyle = `rgb(${level++ % 256}, 32, 64)`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }, 60);
      return stream;
    };
  });
  await page.goto('/');
  const enable = page.getByRole('button', { name: 'Enable blink controls' });
  await expect(enable).toBeVisible();
  expect(assets).toHaveLength(0);
  expect(await page.evaluate(() => window.cameraRequests)).toBe(0);
  await enable.click();
  await expect(page.getByRole('status')).toContainText('Center one face', { timeout: 15000 });
  expect(await page.evaluate(() => window.cameraRequests)).toBe(1);
  const runtimes = assets.filter(url => url.pathname.endsWith('.wasm')).map(url => url.href);
  expect(runtimes.sort()).toEqual([
    `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${dependencies['@mediapipe/tasks-vision']}/wasm/vision_wasm_module_internal.wasm`,
    `https://cdn.jsdelivr.net/npm/onnxruntime-web@${dependencies['onnxruntime-web']}/dist/ort-wasm-simd-threaded.wasm`,
  ]);
  const origin = new URL(baseURL).origin;
  expect(assets.some(url => url.origin === origin && url.pathname.endsWith('.tflite'))).toBe(true);
  expect(assets.some(url => url.origin === origin && url.pathname.endsWith('.onnx'))).toBe(true);
  await page.getByRole('button', { name: 'Show camera preview' }).click();
  await page.getByRole('button', { name: 'Stop camera' }).click();
});

// Drive capture and worker replies separately so pending requests, skipped frames
// and replies arriving after Stop are deterministic. The actual UI and gate run.
async function openCameraFixture(page, mode = 'frames', search = '') {
  await page.addInitScript(mode => {
    const source = document.createElement('canvas');
    source.width = 96;
    source.height = 96;
    const originalWorker = window.Worker;
    const createBitmap = window.createImageBitmap.bind(window);
    let callback, reply, pending, grant;
    let start;
    const fixture = window.cameraFixture = {
      jumps: 0, frames: 0, terminated: false,
      tick(time) {
        start ??= Math.floor(performance.now());
        callback(start + time, { mediaTime: 0, presentationTime: start + time, presentedFrames: ++fixture.frames });
      },
      grant() { grant(); },
      async finish(logits, found = true) {
        const preview = found ? {
          face: await createBitmap(source), left: new Uint8Array(4096), right: new Uint8Array(4096),
        } : null;
        reply({ data: { type: 'result', timeMs: start + pending, preview, logits } });
      },
      get elapsed() { return Math.round(performance.now() - start); },
      get pending() { return pending; },
      get pendingSince() { return start + pending; },
      get ready() { return Boolean(callback); },
    };
    navigator.mediaDevices.getUserMedia = async options => {
      if (mode === 'deny') throw new DOMException('Denied in fixture', 'NotAllowedError');
      if (mode === 'permission') await new Promise(resolve => { grant = resolve; });
      const stream = source.captureStream();
      fixture.track = stream.getVideoTracks()[0];
      fixture.request = options.video;
      return stream;
    };
    HTMLVideoElement.prototype.play = async () => {};
    HTMLVideoElement.prototype.requestVideoFrameCallback = fn => { callback = fn; return 1; };
    HTMLVideoElement.prototype.cancelVideoFrameCallback = () => { callback = null; };
    window.createImageBitmap = (input, ...args) => createBitmap(input instanceof HTMLVideoElement ? source : input, ...args);
    window.Worker = class {
      constructor(url, options) {
        if (!String(url).includes('camera.worker')) return new originalWorker(url, options);
      }
      postMessage(message) {
        if (message.type === 'init') {
          reply = this.onmessage;
          queueMicrotask(() => reply({ data: { type: 'ready', processorSupported: mode.startsWith('processor') } }));
        } else if (message.type === 'track') {
          fixture.processorTrack = message.track;
          if (mode === 'processor-transfer-error') throw new DOMException('Transfer unavailable', 'DataCloneError');
          if (mode === 'processor-init-error') queueMicrotask(() => reply({ data: { type: 'processor-unavailable', message: 'Unsupported processor input' } }));
        } else {
          pending = message.timeMs - start;
          message.frame.close();
        }
      }
      terminate() { fixture.terminated = true; }
    };
  }, mode);
  await page.goto('/' + search);
  await page.evaluate(async () => {
    const { Flight } = await import('/src/flight.ts');
    const flap = Flight.prototype.flap;
    Flight.prototype.flap = function () {
      window.cameraFixture.jumps++;
      return flap.call(this);
    };
  });
  await page.getByRole('button', { name: 'Enable blink controls' }).click();
}

test('live capture prefers a worker track and requests 60 fps', async ({ page }) => {
  await openCameraFixture(page, 'processor');
  await page.waitForFunction(() => Boolean(window.cameraFixture.processorTrack));
  const result = await page.evaluate(() => ({
    request: window.cameraFixture.request, callback: window.cameraFixture.ready,
  }));
  expect(result.request).toMatchObject({ width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } });
  expect(result.callback).toBe(false);
});

for (const mode of ['processor-transfer-error', 'processor-init-error']) {
  test(`live capture falls back to callbacks after ${mode}`, async ({ page }) => {
    await openCameraFixture(page, mode);
    await page.waitForFunction(() => window.cameraFixture.ready);
    await page.evaluate(() => window.cameraFixture.tick(0));
    await page.waitForFunction(() => window.cameraFixture.pending === 0);
    expect(await page.evaluate(() => window.cameraFixture.track.readyState)).toBe('live');
    if (mode === 'processor-transfer-error') {
      expect(await page.evaluate(() => window.cameraFixture.processorTrack.readyState)).toBe('ended');
    }
  });
}

test('callback capture can be selected on a browser with a worker processor', async ({ page }) => {
  await openCameraFixture(page, 'processor', '?capture=callback');
  await page.waitForFunction(() => window.cameraFixture.ready);
  const result = await page.evaluate(() => ({
    request: window.cameraFixture.request, usedProcessor: Boolean(window.cameraFixture.processorTrack),
  }));
  expect(result.request).toMatchObject({ width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } });
  expect(result.usedProcessor).toBe(false);
});

test('a denied camera leaves the game at the start screen with a retry', async ({ page }) => {
  await openCameraFixture(page, 'deny');
  await expect(page.getByRole('status')).toContainText('Camera access was denied');
  await expect(page.getByRole('button', { name: 'Enable blink controls' })).toBeVisible();
  await page.locator('#game-canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Space');
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'ready');
  expect(await page.evaluate(() => window.cameraFixture.jumps)).toBe(0);
});

test('stopping while permission is pending releases the late stream', async ({ page }) => {
  await openCameraFixture(page, 'permission');
  await page.getByRole('button', { name: 'Show camera preview' }).click();
  await page.getByRole('button', { name: 'Stop camera' }).click();
  await page.evaluate(() => window.cameraFixture.grant());
  await expect.poll(() => page.evaluate(() => window.cameraFixture.track?.readyState)).toBe('ended');
  await expect(page.locator('#camera-panel')).toBeHidden();
});

test('the default camera gate jumps on the first high-confidence bilateral frame', async ({ page }) => {
  await openCameraFixture(page);
  await page.waitForFunction(() => window.cameraFixture.ready);
  const panel = page.locator('#camera-panel');
  const toggle = page.getByRole('button', { name: 'Show camera preview' });
  await expect(panel).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(panel).toBeVisible();
  await page.getByRole('button', { name: 'Hide camera preview' }).click();
  await expect(panel).toBeHidden();
  await page.keyboard.press('ArrowUp');
  await page.locator('#game-canvas').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'ready');
  await page.evaluate(() => window.cameraFixture.tick(0));
  await page.waitForFunction(() => window.cameraFixture.pending === 0);
  await page.evaluate(async () => {
    await window.cameraFixture.finish([-4, -4]);
    window.cameraFixture.tick(33);
  });
  await page.waitForFunction(() => window.cameraFixture.pending === 33);
  await page.evaluate(() => window.cameraFixture.finish([2.44, 2.44])); // 0.920, below the default cutoff
  expect(await page.evaluate(() => window.cameraFixture.jumps)).toBe(0);
  await page.evaluate(() => window.cameraFixture.tick(66));
  await page.waitForFunction(() => window.cameraFixture.pending === 66);
  await page.evaluate(() => window.cameraFixture.finish([2.6, 2.6])); // 0.931, above the cutoff
  expect(await page.evaluate(() => window.cameraFixture.jumps)).toBe(1);
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'flying');
  await page.keyboard.press('Space');
  await page.locator('#game-canvas').click({ position: { x: 5, y: 5 } });
  expect(await page.evaluate(() => window.cameraFixture.jumps)).toBe(1);
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'landed');
  const landedTime = await page.evaluate(() => window.cameraFixture.elapsed);
  await page.evaluate(t => window.cameraFixture.tick(t), landedTime);
  await page.waitForFunction(t => window.cameraFixture.pending === t, landedTime);
  await page.evaluate(() => window.cameraFixture.finish([-4, -4]));
  await page.evaluate(t => window.cameraFixture.tick(t), landedTime + 33);
  await page.waitForFunction(t => window.cameraFixture.pending === t, landedTime + 33);
  await page.evaluate(() => window.cameraFixture.finish([3, 3]));
  await expect(page.locator('#game-overlay')).toHaveAttribute('data-phase', 'ready');
});

test('one in-flight frame, jumps from score pairs and stale-reply cleanup', async ({ page }) => {
  await openCameraFixture(page);
  await page.waitForFunction(() => window.cameraFixture.ready);
  async function frame(time, scores, found = true) {
    await page.evaluate(time => window.cameraFixture.tick(time), time);
    await page.waitForFunction(time => window.cameraFixture.pending === time, time);
    await page.evaluate(([scores, found]) => window.cameraFixture.finish(scores, found), [scores, found]);
  }
  await frame(0, [-2, -2]);
  await frame(30, [3, -2]); // wink
  await frame(60, [3, 3]);
  await frame(90, [3, 3]);
  await frame(120, [3, 3]); // held
  await frame(150, null, false);
  await frame(180, [3, 3]);
  await frame(210, [3, 3]); // reacquired closed
  expect(await page.evaluate(() => window.cameraFixture.jumps)).toBe(1);
  await frame(240, [-2, -2]);
  await frame(350, [-2, -2]);
  await page.evaluate(() => window.cameraFixture.tick(380));
  await page.waitForFunction(() => window.cameraFixture.pending === 380);
  await page.evaluate(() => window.cameraFixture.tick(410));
  expect(await page.evaluate(() => window.cameraFixture.pending)).toBe(380);
  // A late closure must never trigger an otherwise valid jump.
  await page.waitForFunction(() => performance.now() - window.cameraFixture.pendingSince > 150);
  await page.evaluate(() => window.cameraFixture.finish([3, 3]));
  expect(await page.evaluate(() => window.cameraFixture.jumps)).toBe(1);
  await page.evaluate(() => window.cameraFixture.tick(440));
  await page.waitForFunction(() => window.cameraFixture.pending === 440);
  await page.getByRole('button', { name: 'Show camera preview' }).click();
  await page.getByRole('button', { name: 'Stop camera' }).click();
  await page.evaluate(() => window.cameraFixture.finish([3, 3]));
  expect(await page.evaluate(() => [window.cameraFixture.jumps, window.cameraFixture.track.readyState,
    window.cameraFixture.terminated])).toEqual([1, 'ended', true]);
  await expect(page.locator('#camera-panel')).toBeHidden();
});

test('hiding the page releases the active camera and worker', async ({ page }) => {
  await openCameraFixture(page);
  await page.waitForFunction(() => window.cameraFixture.ready);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#camera-panel')).toBeHidden();
  expect(await page.evaluate(() => window.cameraFixture.track.readyState)).toBe('ended');
});

test('worker track capture uprights a sideways frame before cropping the two eyes', async ({ page }) => {
  await page.goto('/');
  await page.route(/tasks-vision.*\.js/, route => route.fulfill({
    contentType: 'text/javascript',
    body: `export const FaceDetector = {createFromOptions: async () => ({
      detectForVideo: () => ({detections: [{
        boundingBox: {originX: 0, originY: 0, width: 192, height: 96},
        keypoints: [{x: 0.25, y: 0.5}, {x: 0.75, y: 0.5}],
      }]}),
    })};`,
  }));
  const pixels = await page.evaluate(async () => {
    // Chromium's worker and canvas run the production crop path. Simulate WebKit's
    // VideoFrame source-rectangle behavior with two eyes whose intensities differ.
    const source = `
      const draw = OffscreenCanvasRenderingContext2D.prototype.drawImage;
      OffscreenCanvasRenderingContext2D.prototype.drawImage = function(frame, ...args) {
        if (frame instanceof VideoFrame && args.length === 8) args = args.slice(4);
        return draw.call(this, frame, ...args);
      };
      self.MediaStreamTrackProcessor = class {
        constructor() {
          const image = new OffscreenCanvas(96, 192), ctx = image.getContext('2d');
          ctx.fillStyle = 'rgb(220,220,220)'; ctx.fillRect(0,0,96,96);
          ctx.fillStyle = 'rgb(30,30,30)'; ctx.fillRect(0,96,96,96);
          ctx.fillStyle = 'white'; ctx.fillRect(0,160,24,32);
          this.readable = new ReadableStream({async pull(c) {
            await new Promise(r => setTimeout(r,10));
            c.enqueue(new VideoFrame(image,{timestamp:Math.round(performance.now()*1000)}));
          }});
        }
      };
      await import(${JSON.stringify(new URL('/src/camera.worker.ts', location.href).href)});
      postMessage({type:'loaded'});`;
    const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
    const worker = new Worker(url, {type:'module'});
    try {
      return await new Promise((resolve, reject) => {
        worker.onerror = e => reject(new Error(e.message));
        worker.onmessage = async ({data}) => {
          if (data.type === 'loaded') worker.postMessage({type:'init', classifierUrl:null});
          if (data.type === 'ready') worker.postMessage({type:'track', track:null, mainTimeOrigin:performance.timeOrigin});
          if (data.type === 'request-orientation') {
            const image = new OffscreenCanvas(192, 96), ctx = image.getContext('2d');
            ctx.fillStyle = 'rgb(30,30,30)'; ctx.fillRect(0,0,96,96);
            ctx.fillStyle = 'rgb(220,220,220)'; ctx.fillRect(96,0,96,96);
            ctx.fillStyle = 'white'; ctx.fillRect(0,0,32,24);
            const reference = await createImageBitmap(image);
            worker.postMessage({type:'orientation',reference},[reference]);
          }
          if (data.type === 'error') reject(new Error(data.message));
          if (data.type === 'result') {
            const center = 32 * 64 + 32;
            resolve([data.preview.left[center], data.preview.right[center]]);
          }
        };
      });
    } finally { worker.terminate(); URL.revokeObjectURL(url); }
  });
  expect(pixels).toEqual([220, 30]);
});
