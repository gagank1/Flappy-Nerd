export type EyeLogits = readonly [number, number];
export type EyeClassifier = (
  left: Float32Array,
  right: Float32Array,
) => EyeLogits | null | Promise<EyeLogits | null>;

export const MAX_FRAME_AGE_MS = 150;
export const DEFAULT_CLOSED_PROBABILITY = 0.925;

export class BlinkGate {
  private armed = false;
  private lastFrame = -Infinity;
  private lastJump = -Infinity;

  constructor(private readonly closedProbability = DEFAULT_CLOSED_PROBABILITY) {}

  update(logits: EyeLogits | null, timeMs: number): boolean {
    if (timeMs <= this.lastFrame) return false;
    const valid = logits !== null && logits.every(Number.isFinite);
    if (timeMs - this.lastFrame > MAX_FRAME_AGE_MS || !valid) {
      this.armed = false;
    }
    this.lastFrame = timeMs;
    if (!valid) return false;

    const [left, right] = logits.map(logit => 1 / (1 + Math.exp(-logit)));
    if (left < 0.3 && right < 0.3) this.armed = true;
    if (!this.armed || left < this.closedProbability || right < this.closedProbability) return false;

    // Consume the closure even during cooldown so holding it cannot cause a delayed flap.
    this.armed = false;
    if (timeMs - this.lastJump < 250) return false;
    this.lastJump = timeMs;
    return true;
  }
}
