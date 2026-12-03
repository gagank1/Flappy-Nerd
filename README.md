# Blinky Bird

A full-screen, single-gap browser flyer controlled by blinking. [Play Blinky Bird](https://bird.kaushikcodes.com)

## Accounts and high scores

Open **Leaderboard** on the home screen to see the world’s top ten positive scores. You can view it before signing in or enabling the camera. When players tie, the first to save that score ranks higher.

After landing as a guest, choose **Save this score** to claim the run before blinking back to the home screen. To create an account, choose an available username and save a passkey. Returning players select **Sign in with passkey** and choose their credential.

Once signed in, your personal best appears below your username on the home screen. The game saves improvements automatically and shows **New high score!** on the landing screen when a run beats your previous best.

## Play locally

```bash
cd web-pixi
npm ci
npm run dev
```

Open <http://localhost:5173>. Select **Enable blink controls** and allow the front camera. Blink to start and flap. **Show camera preview** opens the face and eye views while you play.

For local accounts and scores, start Convex alongside Vite. [Local backend setup and passkey tests](web-pixi/convex/README.md)

## Run with Docker

```bash
docker build -t flappy-nerd .
docker run -it --rm -p 8080:8080 flappy-nerd
```

Open <http://localhost:8080>. Blinky Bird prefers WebGPU and falls back to WebGL.

To use local accounts and scores in Docker, start the local Convex backend, set its `SITE_URL` to `http://localhost:8080`, and add `--build-arg VITE_CONVEX_URL=http://127.0.0.1:3210` to the build command. Use the API port printed by Convex if it differs.

Blink controls require localhost or HTTPS. [Development guide and camera measurements](web-pixi/README.md) · [iPhone Safari tap investigation](web-pixi/README.md#why-tap-controls-were-removed)

The image serves the Vite build, including the tracked `web-pixi/src/assets/blinknet-fp32.onnx` model and the face detector. nginx listens on `PORT` (defaults to `8080`).

## Production

The `blinky-bird` Cloud Run service runs in `us-west1` in the `blinky-bird-kaushik` project. It serves the game from nginx with request-based billing and scales to zero when idle. Firebase Hosting manages HTTPS for `bird.kaushikcodes.com` and forwards requests to Cloud Run. [Default Hosting URL](https://blinky-bird-kaushik.web.app) · [Direct Cloud Run URL](https://blinky-bird-768628797249.us-west1.run.app)

The custom domain uses Firebase Hosting's Advanced Setup. In Namecheap, keep the `bird` ownership TXT record with value `hosting-site=blinky-bird-kaushik`. Add an `A` record for `bird` pointing to `199.36.158.100` to route traffic. Firebase Hosting shows the certificate status and any DNS challenges. [Firebase advanced setup](https://firebase.google.com/docs/hosting/custom-domain#advanced_setup)

### Release a commit

Deploy the Convex functions from `web-pixi` with `npx convex deploy`. Export `VITE_CONVEX_URL` with the HTTPS URL of that project’s production deployment. This is the public client URL.

From a clean checkout of the release commit, run these commands at the repository root with Docker and an authenticated `gcloud` CLI.

```bash
image="us-west1-docker.pkg.dev/blinky-bird-kaushik/blinky-bird/game:$(git rev-parse --short HEAD)"
gcloud auth configure-docker us-west1-docker.pkg.dev --quiet
docker build --platform linux/amd64 --build-arg VITE_CONVEX_URL="${VITE_CONVEX_URL:?Set the production Convex URL}" -t "$image" .
docker push "$image"
gcloud run deploy blinky-bird --image="$image" --project=blinky-bird-kaushik --region=us-west1 --quiet
```

After deploying, open `https://bird.kaushikcodes.com` in a fresh browser session to check the public leaderboard and passkey sign-in. Production passkeys use this domain. Enable blink controls to verify model loading. Both `.wasm` requests should go to jsDelivr. The BlazeFace `.tflite` and BlinkNet `.onnx` models should load from the game origin. In Chrome, a fresh blink-enabled visit used about 1.39 MB of Firebase transfer after moving the runtimes to jsDelivr, down from 27.4 MB with both binaries served by the game.
