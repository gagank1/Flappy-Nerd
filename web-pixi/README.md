# Blinky Bird (PixiJS)

[Play Blinky Bird](https://bird.kaushikcodes.com/) · [BlinkNet training and export](https://github.com/gagank1/blinknet)

Enable the camera and blink to fly. Pass through the opening to score a point. After the bird lands, blink to return to the start screen.

## Getting started

Use Node.js 22.12 or newer. Run these commands from the repository root.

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

The production bundle is emitted to `dist/`. Keep the generated `THIRD-PARTY-NOTICES.txt` and the [camera notices](public/BLINK-CAMERA-LICENSE.txt) alongside the application when deploying it.

Playwright covers flight timing, blink-only input, display changes, eye preprocessing, blink gating, the camera lifecycle, and the public leaderboard UI. The camera opt-in test downloads the two WASM runtimes from jsDelivr. To use an installed Chrome, run `PLAYWRIGHT_CHANNEL=chrome npm test`.

Set `BLINKY_TEST_CONVEX_URL` to a disposable local Convex deployment to also run the account and ranking tests. These exercise passkey registration and sign-in, record messages, failed-save retries, concurrent updates, and ties at tenth place. [Backend setup and full test command](convex/README.md)

## Previewing the production build

```bash
npm run preview
```

Then open the displayed local URL.

Append `?debug=1` to show the bird and pipe collision bounds and the ground line.

## Blink controls

Open the game on localhost or over HTTPS and select **Enable blink controls** on the start screen. Allow the front camera, keep one face in view, and blink to fly. Select **Show camera preview** to see the face and both grayscale eye crops. The preview starts closed. Blink detection continues when you hide it. **Stop camera** inside the preview or hiding the page releases the camera.

The game requests 640 × 480 at an ideal 60 FPS. It reads the camera track in a dedicated worker when supported and falls back to video frame callbacks. At startup and after rotation, the worker matches the sensor frame to the upright HTML video preview before detecting a face. This matters on iPhone Safari, where a portrait sensor frame can arrive sideways. The worker draws the entire oriented frame once so both eye crops use the same coordinate system as the detector.

CPU BlazeFace locates the face and eyes. Single-threaded ONNX Runtime Web runs FP32 BlinkNet on both normalized 64 × 64 eye crops in one call. Both eyes must first have a closed probability below 0.30. A single fresh frame with both eyes at or above 0.925 triggers a flap. Another jump requires reopening both eyes and a 250 ms cooldown. Missing tracking and gaps over 150 ms disarm the gate.

On camera opt-in, the game loads the detector and classifier models from its own origin. It downloads the MediaPipe and ONNX Runtime WASM binaries from jsDelivr using the versions pinned in `package.json`. Keep the dependency versions exact so the CDN binaries match their JavaScript loaders.

The BlazeFace short-range model uses the Apache 2.0 license. The shipped BlinkNet model comes from checkpoint `blink-epoch001-val_best_f10.9942.pt`. [BlazeFace model card](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20%28Short%20Range%29.pdf) · [License](public/BLINK-CAMERA-LICENSE.txt) · [BlinkNet model and export decisions](https://github.com/gagank1/blinknet/blob/main/PROJECT_CONTEXT.md)

For troubleshooting, `?blink=off` shows the crops without sending jumps, `?capture=callback` selects video callbacks, and `?capture=processor` requires the direct worker. Use `?replay=/path/to/clip.mp4` to preview a same-origin clip without controlling a flight. To adjust sensitivity, set `?closed=0.90` to a probability above 0.30 and below 1.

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

### Why tap controls were removed

The original tap controls are available at commit `d67c3d5`. On November 25, 2026, we tested them on a physical iPhone in Safari. With the camera off, tapping made the pipes and ground appear to jump backward briefly. The viewport dimensions and the ground’s vertical position stayed stable in the recording. Both tapping and blinking looked smooth with the front camera running. The tap handler was the same in both modes.

The typical frame callback interval was 16.7 ms. Across nine taps per condition, the median of the longest callback interval near each tap was 36.4 ms with the camera off and 21.8 ms with live camera capture. These measurements describe JavaScript scheduling on that phone. Why live capture changed the timing remains open. Other developers have reported similar touch-related hitches in Safari and PixiJS. [WebKit touch timing report](https://bugs.webkit.org/show_bug.cgi?id=273336) · [PixiJS iOS touch report](https://github.com/pixijs/pixijs/issues/11738)

| Experiment | Result on the iPhone |
| --- | --- |
| Suppress native tap effects, switch to WebGL, mute audio, or run a silent audio loop | The shudder persisted. An immediate draw on tap and an extra frame timer shortened callback gaps, but the hitch stayed visible. |
| Render in a worker and send each frame back to the page as an image bitmap | The shudder became smaller and less frequent. |
| Give the display canvas directly to the worker | The first transfer succeeded. A renderer import ran the worker startup code a second time, and sending the detached canvas again threw `DataCloneError` on the start screen. Isolating startup and transferring the canvas once let the game run. Worker intervals near nine taps peaked around 17–18 ms, yet occasional shudder was still visible. [WebKit worker module issue](https://bugs.webkit.org/show_bug.cgi?id=324459) |
| Animate the pipes and ground with CSS transforms | Scrolling looked smoother, but the bird still hitched and the scenery could jump back at impact when it synchronized with the collision position. A follow-up animated the bird too and held the scenery in place at impact. Its motion felt different from the original game. |

We kept the original Pixi renderer and flight physics and chose live blinks as the only gameplay input. The camera preview starts collapsed. The capture video stays active behind the toggle so Safari can keep delivering frames while the face and eye views are hidden.
