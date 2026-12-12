# Blinky Bird

Blink to flap. Guide the bird through the gaps and score a point for each pair of pipes you clear.

**[Play Blinky Bird](https://bird.kaushikcodes.com/)** · [BlinkNet on GitHub](https://github.com/gagank1/blinknet) · [Camera benchmarks](web-pixi/README.md#iphone-camera-findings)

[![Blinky Bird flying between wooden pipes over a lake at sunset](docs/gameplay.png)](https://bird.kaushikcodes.com/)

Select **Enable blink controls**, allow camera access, and look at the screen with both eyes open. Blink once to start and again to flap. After landing, blink to return home. You can play without an account.

## How a blink becomes a flap

1. A [camera worker](web-pixi/src/camera.worker.ts) uses MediaPipe BlazeFace to locate both eyes. It crops each eye, converts it to grayscale, and normalizes it to a 64 × 64 input.
2. [BlinkNet](https://github.com/gagank1/blinknet), a small CNN trained in PyTorch, scores both eyes in a single ONNX Runtime Web call.
3. The [blink detector](web-pixi/src/blink.ts) looks for both eyes to go from open to closed. Holding your eyes shut produces only one flap. Reopening them arms the next one.
4. The [flight simulation](web-pixi/src/flight.ts) advances to the time of the blink before applying the flap. PixiJS draws the scene at the display’s refresh rate using WebGPU or WebGL.

In a [Safari test on one iPhone](web-pixi/README.md#iphone-camera-findings), the worker scored **59.9 frames per second**. The median time from camera capture of the triggering frame to the flap command was **8.4 ms**. That interval excludes the time it takes to close your eyes and the display’s response.

## Camera and accounts

Camera frames and eye crops stay in your browser. The game loads the models from this site and downloads the WebAssembly runtimes from jsDelivr when you enable the camera. Open **Show camera preview** to see the crops or stop the camera. Hiding the page also releases the camera.

Open **Leaderboard** to see the top ten scores. To keep a guest run, choose **Save this score** after landing and register a username and passkey or sign in. Convex saves personal bests. Usernames and best scores can appear publicly, and the first player to save a tied score ranks higher.

## Run locally

Use Node.js 22.12 or newer and npm. The [web app](web-pixi/) includes both models, so you can play without Python, a training dataset, or a backend.

```bash
cd web-pixi
npm ci
npm run dev
```

Open <http://localhost:5173>. Camera access requires localhost or HTTPS. For accounts and scores, follow the [local Convex setup](web-pixi/convex/README.md).

### Build and test

From `web-pixi/`, run the TypeScript check, production build, and Playwright tests.

```bash
npm run build
npx playwright install chromium
npm test
```

The tests simulate camera input. The [development guide](web-pixi/README.md) covers browser support, performance measurements, and the optional passkey integration tests.

### Docker

From the repository root, run the following commands and open <http://localhost:8080>.

```bash
docker build -t blinky-bird .
docker run --rm -p 127.0.0.1:8080:8080 blinky-bird
```

To enable scores, set `SITE_URL` on your Convex deployment to the exact game origin, such as `http://localhost:8080`. Add `--build-arg VITE_CONVEX_URL=http://127.0.0.1:3210` to the build command, substituting your public Convex API URL. Vite embeds this value in the browser bundle. Keep deployment keys out of build arguments and `VITE_*` variables.

## Model credits

The [camera notices](web-pixi/public/BLINK-CAMERA-LICENSE.txt) cover MediaPipe, BlazeFace, and ONNX Runtime Web and credit the [Closed Open Eyes dataset](https://huggingface.co/datasets/MichalMlodawski/closed-open-eyes) used to train BlinkNet.
