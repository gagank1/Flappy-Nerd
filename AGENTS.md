# AGENTS.md

## Scope

This file guides agents working in this repository. Treat `java-og/` and `FlappyNerd.jar` as legacy artifacts only. Do not read, modify, port from, or use them as behavioral authority unless the user explicitly asks for legacy investigation.

The maintained application is the PixiJS browser game in `web-pixi/`.

## Repository Map

- `web-pixi/`: Active Vite + TypeScript + PixiJS game.
- `web-pixi/src/main.ts`: Primary game implementation. Rendering, generated art, input, physics, collision, scoring, pipe questions, resize behavior, and bootstrap all live here.
- `web-pixi/index.html`: Canvas host, responsive page CSS, mobile flap button, and initial `window.triggerJump` hook.
- `web-pixi/package.json`: npm scripts and runtime dependencies.
- `web-pixi/vite.config.ts`: Vite config. Uses `base: './'` so built assets work from relative paths, including Docker/nginx.
- `Dockerfile`: Builds `web-pixi` with Node 22 and serves `dist/` from nginx.
- `README.md`: Root Docker usage.
- `web-pixi/README.md`: Local development, debug flags, and game-specific notes.

## Development Commands

Run commands from `web-pixi/` unless noted.

```bash
npm install
npm run dev
npm run build
npm run preview
```

Root-level Docker flow:

```bash
docker build -t flappy-nerd .
docker run -it --rm -p 8080:80 flappy-nerd
```

Validation baseline before handing off code changes:

```bash
cd web-pixi
npm run build
```

There is no configured test suite or linter at the time of writing. `npm run build` performs TypeScript checking and the Vite production build.

## Runtime Behavior

The game is a 1200 by 800 logical Pixi scene scaled to fit the browser viewport. Most constants in `main.ts` are tuned around that coordinate system, so changes to world dimensions, bird size, pipe geometry, or ground positions can affect collision and scoring.

Pixi is initialized with `preference: 'webgpu'`, antialiasing, capped device pixel ratio, `autoDensity`, and `resizeTo: container`. Pixi can fall back depending on browser support.

The simulation uses a fixed-feel conversion from the original 12 ms Swing timer:

- `ORIGINAL_FRAME_DURATION = 12 / 1000`
- `ORIGINAL_TICKS_PER_SECOND = 1 / ORIGINAL_FRAME_DURATION`
- `MAX_FRAME_DELTA = 0.1`

The ticker supplies real elapsed seconds, clamps large deltas, converts to original ticks, then updates movement and physics. Keep this model intact unless intentionally retuning the feel of the game.

## Main Code Structure

`web-pixi/src/main.ts` is organized around these pieces:

- Texture helpers: `createTexture`, `createCloudTexture`, `createGroundTexture`.
- `Bird`: Pixi container for the player/idle bird, including body, wing, eye, and beak graphics.
- `PipePair`: Three pipe segments, answer text, question text, answer-zone collision bounds, and pipe shift/layout logic.
- `Game`: Owns world containers, state, generated scenery, physics, pipe recycling, collision detection, scoring, debug drawing, FPS counter, and sprite synchronization.
- `GameInput`: Keyboard, pointer, click, touch, and programmatic flap handling.
- `bootstrap`: Pixi app initialization, resize scaling, input binding, global hook binding, and ticker loop.

## Input And Integration Hooks

User input:

- Space key flaps.
- Canvas pointer/touch flaps.
- Mobile-visible `#flap-button` flaps.

External/programmatic input:

- `window.triggerJump()` triggers the same flap behavior.
- `window.gameInput` is assigned after Pixi initialization.

Preserve these hooks when modifying input because other integrations may depend on them.

## Debug Flags

Append query parameters while running the app:

- `?debug=1`: Draws collision rectangles. Red is bird/wrong-answer zone, blue is pipe geometry, green is right-answer zone.
- `?fps=uncapped`: Sets `app.ticker.maxFPS = 0`; simulation remains delta-based and clamped.

## Gameplay Notes

Pipes are recycled from left to right rather than continuously allocated. Questions are simple addition problems generated in `Game.generateQuestion()`, with one correct answer and one wrong answer assigned randomly to the top or bottom answer zone.

Collision intentionally kills the player on:

- Top pipe body.
- Middle pipe body.
- Bottom pipe body.
- Wrong answer zone.

The right answer zone does not kill the player. Scoring is computed from `birdWorldX` relative to `FIRST_PIPE_X` and `PIPE_SPACING`, not from explicit pipe-passed flags.

## Code Style And Change Guidance

- Keep edits scoped to `web-pixi/` unless changing root docs or Docker behavior.
- Ignore `java-og/` and `FlappyNerd.jar` entirely for normal work.
- Prefer preserving the single-file structure in `main.ts` for small changes. Split files only when a change clearly benefits from it.
- Use TypeScript strictness already configured in `tsconfig.json`.
- Keep Pixi drawing APIs and generated graphics consistent with the existing style. There are no external image assets.
- Avoid introducing new runtime dependencies unless they materially simplify a requested feature.
- Be careful with text sizing and positions: answer text and question text are placed in world coordinates and can affect readability inside narrow pipe zones.
- When changing collision, update both runtime bounds and debug rendering so `?debug=1` remains trustworthy.
- When changing logical dimensions or resize behavior, test desktop and mobile-shaped viewports because world scaling is centralized in `bootstrap.resize()`.

## Generated And Ignored Files

Do not edit or commit dependency/build outputs:

- `web-pixi/node_modules/`
- `web-pixi/dist/`

The root `package-lock.json` is effectively empty metadata and is not the active app lockfile. The active lockfile is `web-pixi/package-lock.json`.

## Handoff Checklist

Before finishing a code change:

1. Run `npm run build` from `web-pixi/`.
2. If gameplay/rendering changed, also run `npm run dev` or `npm run preview` and manually check a browser.
3. Check `?debug=1` when collision geometry changed.
4. Confirm `window.triggerJump()` still works if input or bootstrap code changed.
5. Mention any validation you could not perform.
