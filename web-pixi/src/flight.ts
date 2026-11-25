// Positions and speeds are in viewport heights and viewport heights per second.
// The source art uses 512 texels per viewport height, independent of screen width.
export const ART_UNIT = 1 / 512;
const BIRD_LEFT = 0.2;
export const FLOOR_Y = 0.79;
export const BIRD_WIDTH = 34 * ART_UNIT;
export const BIRD_HEIGHT = 24 * ART_UNIT;
export const PIPE_WIDTH = 52 * ART_UNIT;
export const PIPE_GAP = 120 * ART_UNIT;
export const PIPE_SPEED = 150 * ART_UNIT;

// Fit to the reference's jump heights and times in continuous time.
const GRAVITY = 900 * ART_UNIT;
const LAUNCH_SPEED = -255 * ART_UNIT;
const FLAP_SPEED = -285 * ART_UNIT;
const TERMINAL_SPEED = 300 * ART_UNIT;
const CEILING = -1.5 * BIRD_HEIGHT;
const COLLISION_INTERVAL = 1 / 240;

const FIRST_PIPE = 396 * ART_UNIT;
const OPENING_SPACINGS = [182 * ART_UNIT, 197 * ART_UNIT];
const PIPE_SPACING = 195 * ART_UNIT;
const MIN_GAP_TOP = 80;
const GAP_TOP_COUNT = 122;
const READY_HALF_CYCLE = 16 / 30;
const NOSE_UP = -20;
const FLIGHT_TURN_SPEED = 90;
const FLAP_PITCH = NOSE_UP - FLIGHT_TURN_SPEED / 30;
const WING_FRAMES = [0, 1, 2, 1];

export type FlightPhase = 'ready' | 'flying' | 'falling' | 'landed';
export type FlightSound = 'wing' | 'point' | 'hit' | 'fall';

export interface HitMask {
  width: number;
  height: number;
  pixels: Uint8Array;
}

interface Pipe {
  x: number;
  gapTop: number;
  scored: boolean;
}

export class Flight {
  phase: FlightPhase = 'ready';
  y = 0.5;
  distance = 0;
  score = 0;
  round = 0;
  readonly pipes: Pipe[] = [];

  private velocity = 0;
  private pitch = 0;
  private wingTime = 0;
  private readyTime = 0;
  private readyDistance = 0;
  private aspect = 1;
  private nextPipe = FIRST_PIPE;
  private spawnedPipes = 0;
  private readonly sparePipes: Pipe[] = [];
  private readonly groundContact: number;

  constructor(
    private readonly birdMask: HitMask,
    private readonly pipeMask: HitMask,
    private readonly playSound: (sound: FlightSound) => void,
    private readonly random = Math.random,
  ) {
    const bottomRow = Math.floor(birdMask.pixels.lastIndexOf(1) / birdMask.width);
    this.groundContact = FLOOR_Y - (bottomRow + 1 - birdMask.height / 2) * ART_UNIT;
  }

  get wingFrame(): number {
    const index = Math.max(0, Math.floor(this.wingTime * 6) - 1);
    return WING_FRAMES[index % WING_FRAMES.length];
  }

  get angle(): number {
    return Math.max(NOSE_UP, this.pitch);
  }

  get birdX(): number {
    return BIRD_LEFT * this.aspect + BIRD_WIDTH / 2;
  }

  get floorDistance(): number {
    return this.readyDistance + this.distance;
  }

  resize(aspect: number): void {
    this.aspect = aspect;
    if (this.phase === 'flying') this.extendCourse();
  }

  flap(): void {
    switch (this.phase) {
      case 'ready':
        this.phase = 'flying';
        this.velocity = LAUNCH_SPEED;
        this.pitch = FLAP_PITCH;
        this.extendCourse();
        this.playSound('wing');
        break;
      case 'flying':
        if (this.y > CEILING) {
          this.velocity = FLAP_SPEED;
          this.pitch = FLAP_PITCH;
          this.playSound('wing');
        }
        break;
      case 'landed':
        this.phase = 'ready';
        this.round++;
        this.y = 0.5;
        this.pitch = this.readyTime = this.wingTime = 0;
        this.score = this.distance = this.readyDistance = 0;
        this.nextPipe = FIRST_PIPE;
        this.spawnedPipes = 0;
        this.sparePipes.push(...this.pipes);
        this.pipes.length = 0;
        break;
    }
  }

  advance(seconds: number): void {
    if (seconds <= 0 || this.phase === 'landed') return;
    if (this.phase === 'ready') {
      this.readyTime = (this.readyTime + seconds) % (2 * READY_HALF_CYCLE);
      // The ready bob is two parabolic arcs fitted to the reference poses.
      const phase = (this.readyTime + 26 / 30) % (2 * READY_HALF_CYCLE);
      const offset = 225 * (phase % READY_HALF_CYCLE - 0.25) ** 2;
      this.y = 0.5 + (phase < READY_HALF_CYCLE ? 30.5625 - offset : offset - 1.5625) * ART_UNIT;
      this.readyDistance += PIPE_SPEED * seconds;
      this.wingTime += seconds;
      return;
    }
    if (this.phase === 'falling') {
      this.fall(seconds);
      return;
    }

    // Split only the current frame's elapsed time to catch narrow pipe edges.
    const steps = Math.ceil(seconds / COLLISION_INTERVAL);
    const step = seconds / steps;
    for (let index = 0; index < steps; index++) {
      this.distance += PIPE_SPEED * step;
      this.wingTime += step;
      this.moveVertically(step, GRAVITY, TERMINAL_SPEED);
      this.pitch = Math.min(90, this.pitch + FLIGHT_TURN_SPEED * step);
      if (this.checkCollisionsAndScore()) {
        if (this.y < this.groundContact) this.fall((steps - index - 1) * step);
        return;
      }
    }
    this.extendCourse();
  }

  private moveVertically(seconds: number, gravity: number, speedLimit: number): void {
    const startSpeed = this.velocity;
    if (startSpeed < 0) {
      const riseTime = Math.min(seconds, -startSpeed / gravity);
      const rise = -startSpeed * riseTime - gravity * riseTime ** 2 / 2;
      this.y = Math.max(this.y, CEILING + rise);
    }
    const accelerating = Math.min(seconds, (speedLimit - startSpeed) / gravity);
    this.y += startSpeed * accelerating + gravity * accelerating ** 2 / 2;
    this.y += speedLimit * (seconds - accelerating);
    this.velocity = Math.min(speedLimit, startSpeed + gravity * seconds);
  }

  private fall(seconds: number): void {
    this.moveVertically(seconds, 2 * GRAVITY, 450 * ART_UNIT);
    this.pitch = Math.min(90, this.pitch + 240 * seconds);
    if (this.y >= this.groundContact) {
      this.y = this.groundContact;
      this.phase = 'landed';
    }
  }

  private extendCourse(): void {
    const rightEdge = this.distance + this.aspect - this.birdX;
    while (this.nextPipe <= rightEdge + PIPE_SPACING) {
      const pipe = this.sparePipes.pop() ?? { x: 0, gapTop: 0, scored: false };
      pipe.x = this.nextPipe;
      pipe.gapTop = (MIN_GAP_TOP + Math.floor(this.random() * GAP_TOP_COUNT)) * ART_UNIT;
      pipe.scored = false;
      this.pipes.push(pipe);
      this.nextPipe += OPENING_SPACINGS[this.spawnedPipes] ?? PIPE_SPACING;
      this.spawnedPipes++;
    }
    const leftEdge = this.distance - this.birdX - PIPE_WIDTH / 2;
    while (this.pipes.length && this.pipes[0].x < leftEdge) {
      this.sparePipes.push(this.pipes.shift()!);
    }
  }

  private checkCollisionsAndScore(): boolean {
    if (this.y >= this.groundContact) {
      this.y = this.groundContact;
      this.phase = 'landed';
      this.playSound('hit');
      return true;
    }

    const halfWidth = (BIRD_WIDTH + PIPE_WIDTH) / 2;
    for (const pipe of this.pipes) {
      const x = pipe.x - this.distance;
      if (x >= halfWidth) break;
      if (x > -halfWidth && (this.hitsPipe(x, pipe.gapTop, true)
        || this.hitsPipe(x, pipe.gapTop + PIPE_GAP, false))) {
        this.phase = 'falling';
        this.velocity = 180 * ART_UNIT;
        this.pitch = this.angle;
        this.playSound('hit');
        this.playSound('fall');
        return true;
      }
      if (!pipe.scored && x <= 0) {
        pipe.scored = true;
        this.score++;
        this.playSound('point');
      }
    }
    return false;
  }

  private hitsPipe(x: number, edge: number, upper: boolean): boolean {
    const birdTop = this.y - BIRD_HEIGHT / 2;
    if (upper ? birdTop >= edge : birdTop + BIRD_HEIGHT <= edge) return false;

    // Sample the opaque texels of the neutral wing pose in the pipe's local space.
    const bird = this.birdMask;
    const pipe = this.pipeMask;
    const xOffset = Math.floor((PIPE_WIDTH / 2 - BIRD_WIDTH / 2 - x) / ART_UNIT + 0.5);
    const yOffset = (birdTop - edge) / ART_UNIT;
    const left = Math.max(0, -xOffset);
    const right = Math.min(bird.width, pipe.width - xOffset);
    for (let y = 0; y < bird.height; y++) {
      const row = Math.floor((y + yOffset + 0.5) * (upper ? -1 : 1));
      if (row < 0 || row >= pipe.height) continue;
      for (let col = left; col < right; col++) {
        if (bird.pixels[y * bird.width + col] && pipe.pixels[row * pipe.width + col + xOffset]) {
          return true;
        }
      }
    }
    return false;
  }
}
