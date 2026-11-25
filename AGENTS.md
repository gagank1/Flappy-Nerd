# AGENTS.md

## Scope

The maintained application is the PixiJS browser game in web-pixi/. Treat java-og/ and FlappyNerd.jar as legacy artifacts. Read or change them only when the user specifically asks for legacy work.

## Repository map

- web-pixi/src/main.ts owns the Pixi scene, input bindings, viewport layout, and bootstrap.
- web-pixi/src/flight.ts owns the continuous-time flight simulation, obstacles, collision, and scoring.
- web-pixi/src/flight-art.ts loads the original sprite atlas and scenery in web-pixi/src/assets/flight/. web-pixi/src/flight-audio.ts plays the game cues.
- web-pixi/src/camera.ts and the camera worker own the blink input. The models load when the player opts in.
- web-pixi/index.html and web-pixi/src/game.css contain the canvas host and controls.
- web-pixi/package-lock.json is the active npm lockfile. The root lockfile is metadata.
- Vite uses relative asset paths for local preview and Docker/nginx. Docker builds the game with Node 22.

## Development and validation

Run from web-pixi/.

~~~bash
npm install
npm run dev
npm run build
npm test
~~~

The build checks TypeScript and builds the production bundle. The Playwright suite covers gameplay, preprocessing, blink gating, and the camera lifecycle. Use PLAYWRIGHT_CHANNEL=chrome npm test with an installed desktop Chrome.

For gameplay and rendering work, inspect a browser at desktop and phone-shaped sizes. Check ?debug=1 when collision geometry changes. Verify that a detected blink starts a flight and manual playfield or keyboard input cannot flap. Close any temporary development servers, browsers, and debugging sessions you started for validation.

## Gameplay and PixiJS

- Read .agents/skills/pixijs/SKILL.md and the relevant topic files for PixiJS work. The official 2D skill matches the installed version, and the 3D companion skill is in .agents/skills/pixijs-3d/. Refresh the skills when upgrading PixiJS.
- The canvas fills the viewport at the browser-reported device pixel ratio. Match layout to app.screen in CSS pixels. Gameplay positions and velocities use viewport heights and seconds. Wider screens show more course. Use horizontal distance from the bird to preserve pipe timing on resize.
- Keep the private Pixi ticker uncapped. Advance gameplay before drawing and share the same clock with input. Pause drawing when the landed scene becomes static, redraw it on resize, and restart the ticker on retry. Limit catch-up after long frames and reset elapsed time when visibility changes.
- Prefer WebGPU with WebGL fallback, opaque output, and disabled antialiasing. Use nearest-neighbor sampling and shared textures for pixel art. Reuse sprites and pipe pairs. Update transforms and tile offsets in the ticker. Keep debug geometry opt-in.
- Use fresh camera-detected blinks as the sole gameplay input. Keep camera controls accessible as DOM buttons.
- Offer **Enable blink controls** on the start screen. Request camera access and load the detector and classifier only after the player selects it. Keep the camera preview collapsed by default and allow toggling it during play.

Keep edits scoped to the maintained application and relevant project docs. Use strict TypeScript, and keep dependencies limited to what the current feature needs. Avoid committing node_modules/, dist/, or test-results/.
