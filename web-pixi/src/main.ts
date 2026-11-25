import { Application, Container, Graphics, Sprite, Texture, TilingSprite, UPDATE_PRIORITY } from 'pixi.js';
import { ART_UNIT, BIRD_HEIGHT, BIRD_WIDTH, FLOOR_Y, PIPE_GAP, Flight } from './flight';
import { loadFlightArt, type FlightArt } from './flight-art';
import { FlightAudio } from './flight-audio';

interface PipeSprites {
  root: Container;
  upper: Container;
  lower: Container;
  upperSprite: Sprite;
  lowerSprite: Sprite;
}

class FlightView {
  private readonly sky: TilingSprite;
  private readonly floor: TilingSprite;
  private readonly pipes = new Container();
  private readonly actors = new Container();
  private readonly score = new Container();
  private readonly bird: Sprite;
  private readonly debugBird?: Graphics;
  private readonly debugFloor?: Sprite;
  private readonly pairs: PipeSprites[] = [];
  private readonly digits: Sprite[] = [];
  private previousScore = -1;
  private round = 0;

  constructor(stage: Container, private readonly art: FlightArt, private readonly debug: boolean) {
    this.sky = new TilingSprite({ texture: art.skies[0] });
    this.floor = new TilingSprite({ texture: art.banks[0] });
    this.bird = new Sprite({ texture: art.birds[0][0], anchor: 0.5 });
    this.actors.addChild(this.bird);
    stage.addChild(this.sky, this.pipes, this.floor, this.actors, this.score);

    if (debug) {
      const width = BIRD_WIDTH / ART_UNIT;
      const height = BIRD_HEIGHT / ART_UNIT;
      this.debugBird = new Graphics().rect(-width / 2, -height / 2, width, height)
        .stroke({ width: 1, color: 0xff5078 });
      this.debugFloor = new Sprite({ texture: Texture.WHITE, tint: 0xff5078 });
      this.actors.addChild(this.debugBird);
      stage.addChild(this.debugFloor);
    }
  }

  resize(width: number, height: number, birdX: number): void {
    const scale = height * ART_UNIT;
    const floorY = height * FLOOR_Y;
    this.sky.setSize(width, floorY);
    this.sky.tileScale.set(scale);
    this.sky.tilePosition.x = (width - this.sky.texture.width * scale) / 2;

    this.floor.setSize(width, height - floorY);
    this.floor.tileScale.set(scale);
    this.floor.y = floorY;

    this.pipes.scale.set(scale);
    this.pipes.x = this.actors.x = birdX * height;
    this.actors.scale.set(scale);
    this.score.scale.set(scale * 2);
    this.score.position.set(width / 2, height * 0.1);
    if (this.debugFloor) {
      this.debugFloor.setSize(width, scale);
      this.debugFloor.y = floorY;
    }
  }

  draw(flight: Flight): void {
    if (flight.round !== this.round) {
      this.round = flight.round;
      const palette = this.round % this.art.skies.length;
      this.sky.texture = this.art.skies[palette];
      this.floor.texture = this.art.banks[palette];
      for (const { upperSprite, lowerSprite } of this.pairs) {
        upperSprite.texture = lowerSprite.texture = this.art.pipes[palette];
      }
    }
    const birdY = flight.y / ART_UNIT;
    this.bird.y = birdY;
    this.bird.angle = flight.angle;
    this.bird.texture = this.art.birds[this.round % this.art.birds.length][flight.wingFrame];
    if (this.debugBird) this.debugBird.y = birdY;
    this.floor.tilePosition.x = -(flight.floorDistance / ART_UNIT % this.floor.texture.width) * this.floor.tileScale.x;

    for (let index = 0; index < flight.pipes.length; index++) {
      const pipe = flight.pipes[index];
      const pair = this.pairs[index] ?? this.createPair();
      pair.root.visible = true;
      pair.root.x = (pipe.x - flight.distance) / ART_UNIT;
      pair.upper.y = pipe.gapTop / ART_UNIT;
      pair.lower.y = (pipe.gapTop + PIPE_GAP) / ART_UNIT;
    }
    for (let index = flight.pipes.length; index < this.pairs.length; index++) {
      this.pairs[index].root.visible = false;
    }

    this.score.visible = flight.phase !== 'ready';
    if (flight.score !== this.previousScore) {
      this.drawScore(flight.score);
    }
  }

  private createPair(): PipeSprites {
    const root = new Container();
    const upper = new Container();
    const lower = new Container();
    upper.scale.y = -1;
    const texture = this.art.pipes[this.round % this.art.pipes.length];
    const upperSprite = new Sprite({ texture, anchor: { x: 0.5, y: 0 } });
    const lowerSprite = new Sprite({ texture, anchor: { x: 0.5, y: 0 } });
    upper.addChild(upperSprite);
    lower.addChild(lowerSprite);
    if (this.debug) {
      const bounds = new Graphics().rect(-texture.width / 2, 0, texture.width, texture.height)
        .stroke({ width: 1, color: 0x69eeff });
      upper.addChild(bounds);
      lower.addChild(new Graphics(bounds.context));
    }
    root.addChild(upper, lower);
    this.pipes.addChild(root);
    const pair = { root, upper, lower, upperSprite, lowerSprite };
    this.pairs.push(pair);
    return pair;
  }

  private drawScore(value: number): void {
    this.previousScore = value;
    const text = String(value);
    const width = this.art.digits[0].width;
    for (let index = 0; index < text.length; index++) {
      const texture = this.art.digits[Number(text[index])];
      if (!this.digits[index]) {
        const digit = new Sprite(texture);
        this.score.addChild(digit);
        this.digits.push(digit);
      }
      const digit = this.digits[index];
      digit.visible = true;
      digit.texture = texture;
      digit.x = (index - text.length / 2) * width;
    }
    for (let index = text.length; index < this.digits.length; index++) {
      this.digits[index].visible = false;
    }
  }
}

interface GameInput {
  flap(time?: number): void;
}

async function bootstrap(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas')!;
  const container = document.querySelector<HTMLElement>('#game-container')!;
  const overlay = document.querySelector<HTMLElement>('#game-overlay')!;
  const title = document.querySelector<HTMLElement>('#game-title')!;
  const gameOver = document.querySelector<HTMLElement>('#game-over')!;
  const action = document.querySelector<HTMLButtonElement>('#game-action')!;
  const help = document.querySelector<HTMLElement>('#game-help')!;
  const params = new URLSearchParams(location.search);

  const app = new Application();
  const [art] = await Promise.all([
    loadFlightArt(),
    app.init({
      canvas,
      width: container.clientWidth,
      height: container.clientHeight,
      resolution: window.devicePixelRatio,
      autoDensity: true,
      antialias: false,
      backgroundColor: 0x17243a,
      preference: ['webgpu', 'webgl'],
      powerPreference: 'high-performance',
      autoStart: false,
      eventMode: 'none',
      eventFeatures: { move: false, globalMove: false, click: false, wheel: false },
    }),
  ]);

  const audio = new FlightAudio();
  const flight = new Flight(art.birdMask, art.pipeMask, sound => audio.play(sound));
  const view = new FlightView(app.stage, art, params.get('debug') === '1');
  const layout = () => {
    const { width, height } = app.screen;
    flight.resize(width / height);
    view.resize(width, height, flight.birdX);
    view.draw(flight);
  };
  app.renderer.on('resize', layout);
  layout();

  const resizeCanvas = () => {
    const { clientWidth: width, clientHeight: height } = container;
    const resolution = window.devicePixelRatio;
    if (width && height && (width !== app.screen.width || height !== app.screen.height
      || resolution !== app.renderer.resolution)) {
      app.renderer.resize(width, height, resolution);
      if (!app.ticker.started && !document.hidden) app.render();
    }
  };
  new ResizeObserver(resizeCanvas).observe(container);
  window.addEventListener('resize', resizeCanvas);

  function watchPixelRatio() {
    const media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    media.addEventListener('change', () => {
      resizeCanvas();
      watchPixelRatio();
    }, { once: true });
  }
  watchPixelRatio();

  let time = performance.now();
  function advanceTo(nextTime: number) {
    if (nextTime <= time) return;
    const elapsed = Math.min(nextTime - time, 100);
    time = nextTime;
    flight.advance(elapsed / 1000);
  }
  const gameInput: GameInput = {
    flap(inputTime = performance.now()) {
      if (document.hidden) return;
      const now = performance.now();
      const wasPaused = !app.ticker.started;
      if (wasPaused) time = now;
      else advanceTo(inputTime > 0 && inputTime < now ? inputTime : now);
      flight.flap();
      if (wasPaused) app.start();
    },
  };
  window.gameInput = gameInput;
  window.triggerJump = () => gameInput.flap();

  function manualFlap(event: Event) {
    audio.unlock();
    gameInput.flap(event.timeStamp);
  }
  window.addEventListener('keydown', event => {
    if ((event.code !== 'Space' && event.code !== 'ArrowUp') || event.repeat || event.defaultPrevented) return;
    if (event.target instanceof HTMLButtonElement && event.target !== action) return;
    event.preventDefault();
    manualFlap(event);
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) manualFlap(event);
  });
  action.addEventListener('click', manualFlap);
  // Touch pointerdowns advance gameplay immediately. iOS grants audio on release.
  window.addEventListener('pointerup', () => audio.unlock(), { capture: true, once: true });
  window.addEventListener('click', () => audio.unlock(), { capture: true, once: true });

  function showPhase() {
    const { phase } = flight;
    if (overlay.dataset.phase === phase) return;
    overlay.dataset.phase = phase;
    overlay.hidden = phase === 'flying';
    title.hidden = phase !== 'ready';
    gameOver.hidden = phase === 'ready' || phase === 'flying';
    action.hidden = phase === 'falling';
    action.textContent = phase === 'ready' ? 'Fly' : 'Try again';
    help.hidden = phase !== 'ready';
  }
  showPhase();

  app.ticker.add(() => {
    // The same clock advances to input events between animation frames.
    advanceTo(performance.now());
    view.draw(flight);
    showPhase();
    // Run the final draw before stopping the ticker on the static landing screen.
    if (flight.phase === 'landed') app.ticker.addOnce(app.stop, undefined, UPDATE_PRIORITY.UTILITY);
  }, undefined, UPDATE_PRIORITY.HIGH);
  document.addEventListener('visibilitychange', () => {
    time = performance.now();
    if (document.hidden) app.stop();
    else if (flight.phase === 'landed') app.render();
    else app.start();
  });
  if (!document.hidden) app.start();

  if (params.get('camera') !== 'off') {
    void import('./camera').then(({ bindCamera }) => bindCamera())
      .catch(error => console.error('Unable to load the camera controls.', error));
  }
}

void bootstrap().catch(error => {
  console.error(error);
  document.querySelector<HTMLElement>('#game-error')!.hidden = false;
});

declare global {
  interface Window {
    triggerJump: () => void;
    gameInput?: GameInput;
  }
}
