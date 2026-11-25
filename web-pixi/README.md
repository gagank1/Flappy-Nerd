# Blinky Bird (PixiJS)

A full-screen, single-gap flyer with original pixel art and sound cues. Tap the playfield or press Space or Up Arrow to fly. Pass through the opening to score a point. After the bird lands, choose **Try again** to return to the start screen.

## Getting started

```bash
cd web-pixi
npm ci
npm run dev
```

Open <http://localhost:5173> in your browser. PixiJS 8.23.0 prefers WebGPU with a WebGL fallback. The project includes the official PixiJS agent skills. [2D skill](../.agents/skills/pixijs/SKILL.md) · [3D companion](../.agents/skills/pixijs-3d/SKILL.md) · [MIT notice](../.agents/skills/PIXIJS-LICENSE.txt)

## Build and test

```bash
npm run build
npx playwright install chromium
npm test
```

The production bundle is emitted to `dist/`. Playwright covers flight timing, touch and keyboard input, display changes, eye preprocessing, blink gating, and the camera lifecycle. The camera opt-in test downloads the two WASM runtimes from jsDelivr. To use an installed Chrome, run `PLAYWRIGHT_CHANNEL=chrome npm test`.

## Previewing the production build

```bash
npm run preview
```

Then open the displayed local URL.

## Debug flags

- Append `?debug=1` to show the bird and pipe collision bounds and the ground line.
- Append `?camera=off` to hide blink controls for a camera-free visual check.

## Blink-tap hook

The global function `window.triggerJump()` is available and will trigger the same flap action as keyboard, mouse, or touch input. This hook is defined in `index.html` and re-bound in `src/main.ts` once the PixiJS game initializes.

## Blink controls

Open the game on localhost or over HTTPS and select **Enable blink controls** on the start screen. Allow the front camera, keep one face in view, and blink to fly. The preview shows the face and both grayscale eye crops. **Stop camera** or hiding the page releases the camera. Keyboard, touch, and mouse input are available too.

The game requests 640 × 480 at an ideal 60 FPS. It reads the camera track in a dedicated worker when supported and falls back to video frame callbacks. At startup and after rotation, the worker matches the sensor frame to the upright HTML video preview before detecting a face. This matters on iPhone Safari, where a portrait sensor frame can arrive sideways. The worker draws the entire oriented frame once so both eye crops use the same coordinate system as the detector.

CPU BlazeFace locates the face and eyes. Single-threaded ONNX Runtime Web runs FP32 BlinkNet on both normalized 64 × 64 eye crops in one call. Both eyes must first have a closed probability below 0.30. A single fresh frame with both eyes at or above 0.925 triggers `window.triggerJump()`. Another jump requires reopening both eyes and a 250 ms cooldown. Missing tracking and gaps over 150 ms disarm the gate.

On camera opt-in, the game loads the detector and classifier models from its own origin. It downloads the MediaPipe and ONNX Runtime WASM binaries from jsDelivr using the versions pinned in `package.json`. Keep the dependency versions exact so the CDN binaries match their JavaScript loaders.

The BlazeFace short-range model uses the Apache 2.0 license. The shipped BlinkNet model comes from checkpoint `blink-epoch001-val_best_f10.9942.pt`. [BlazeFace model card](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20%28Short%20Range%29.pdf) · [License](public/BLINK-CAMERA-LICENSE.txt) · [BlinkNet model and export decisions](https://github.com/gagank1/blinknet/blob/main/PROJECT_CONTEXT.md)

For troubleshooting, `?blink=off` shows the crops without sending jumps, `?capture=callback` selects video callbacks, and `?capture=processor` requires the direct worker. Use `?replay=/path/to/clip.mp4` to process a same-origin clip. To adjust sensitivity, set `?closed=0.90` to a probability above 0.30 and below 1.

## iPhone camera findings

Live Safari gameplay on one iPhone, November 25, 2026. Each camera mode ran for 5.5 seconds after warmup with the same single-frame gate. Capture time is Safari's estimate for the source frame. The jump endpoint is entry to the game command.

| Front camera request | Granted FPS | Scored FPS | Capture to score, p50 / p95 | Triggering frame to jump, p50 |
| --- | ---: | ---: | ---: | ---: |
| **640 × 480 at 60 FPS** | **60** | **59.9** | **8.2 / 9.0 ms** | **8.4 ms** (6 jumps) |
| 640 × 480 at 30 FPS | 30 | 30.0 | 12.3 / 13.2 ms | 12.5 ms (12 jumps) |
| 1280 × 720 at 60 FPS | 30 | 30.0 | 16.9 / 18.0 ms | 16.9 ms (11 jumps) |

The 60 FPS run scored 330 unique frames. Median face localization took 6.1 ms and the classifier took 0.4 ms. The camera advertised a 1–60 FPS range in all three modes. Checking delivered frame timestamps established which resolution sustained 60 FPS.

In a separate 30 FPS test the direct worker beat callback capture in all five paired rounds. Across 3,383 scored frames, capture to score was 12.4 / 13.6 ms (p50 / p95) on the worker and 20.1 / 28.3 ms with callbacks. First visible eyelid movement to an actual jump had a median of 44.7 ms for four worker blinks and 52.2 ms for three callback blinks. The 60 FPS run did not label blink onset or measure physical display response.

Replaying the 0.925 threshold on ten rounds produced jumps on 29/30 prompted blinks, 4/20 winks and 0/60 open-eye intervals. Two fresh rounds with that threshold actively controlling the game caught 5/6 blinks and triggered on 1/4 winks. These observations describe one player's tradeoff. Lowering the cutoff to 0.90 recovered one additional blink and triggered on one additional wink across all ten rounds.

## Display and timing

The canvas fills the browser viewport at the reported device pixel ratio. Bird size, gap height, and scroll speed scale with viewport height, so wider screens reveal more of the course and a rotation preserves the current flight. The ground and pipes scroll at the same speed. Pixi advances the physics using elapsed seconds and draws on each available browser animation frame. After landing, the scene redraws on resize and resumes the animation loop on retry. Jump heights and pipe cadence were calibrated against FlapPyBird. [Timing reference](https://github.com/sourabhv/FlapPyBird/tree/95af73307f7c05f2ba8f208e911097cbb56b689a)
