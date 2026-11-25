export const EYE_SIZE = 64;

type Point = { x: number; y: number };
export type CropBox = { x: number; y: number; width: number; height: number };

// Python's round() chooses the even integer at an exact half pixel.
function pixelEdge(value: number): number {
  const floor = Math.floor(value);
  return value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value);
}

export function eyeBoxes(left: Point, right: Point, width: number, height: number): [CropBox, CropBox] {
  const distance = Math.hypot(left.x - right.x, left.y - right.y);
  const radius = Math.max(32, 0.434 * distance) * 2.4 / 2;
  function box(center: Point): CropBox {
    const x = Math.max(0, pixelEdge(center.x - radius));
    const y = Math.max(0, pixelEdge(center.y - radius));
    return {
      x, y,
      width: Math.min(width, pixelEdge(center.x + radius)) - x,
      height: Math.min(height, pixelEdge(center.y + radius)) - y,
    };
  }
  return [box(left), box(right)];
}

// Pillow uses a separable, antialiased bilinear filter with 22-bit coefficients
// and rounds to an 8-bit pixel after each pass. Canvas downsampling varies by browser.
const WEIGHT_SCALE = 2 ** 22;
function filterWeights(length: number) {
  const scale = length / EYE_SIZE;
  const support = Math.max(1, scale);
  return Array.from({ length: EYE_SIZE }, (_, dest) => {
    const center = (dest + 0.5) * scale;
    const start = Math.max(0, Math.floor(center - support + 0.5));
    const end = Math.min(length, Math.floor(center + support + 0.5));
    const weights = Array.from({ length: end - start }, (_, i) =>
      Math.max(0, 1 - Math.abs(start + i + 0.5 - center) / support));
    const sum = weights.reduce((total, weight) => total + weight, 0);
    return { start, weights: weights.map(weight => Math.round(weight / sum * WEIGHT_SCALE)) };
  });
}

export function prepareEye({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>) {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = (19595 * data[p] + 38470 * data[p + 1] + 7471 * data[p + 2] + 32768) >> 16;
  }

  const columns = filterWeights(width);
  const horizontal = new Uint8Array(height * EYE_SIZE);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < EYE_SIZE; x++) {
      const { start, weights } = columns[x];
      let sum = 0;
      for (let k = 0; k < weights.length; k++) sum += weights[k] * gray[y * width + start + k];
      horizontal[y * EYE_SIZE + x] = Math.round(sum / WEIGHT_SCALE);
    }
  }

  const pixels = new Uint8Array(EYE_SIZE * EYE_SIZE);
  const input = new Float32Array(pixels.length);
  const rows = filterWeights(height);
  for (let y = 0; y < EYE_SIZE; y++) {
    const { start, weights } = rows[y];
    for (let x = 0; x < EYE_SIZE; x++) {
      let sum = 0;
      for (let k = 0; k < weights.length; k++) sum += weights[k] * horizontal[(start + k) * EYE_SIZE + x];
      const i = y * EYE_SIZE + x;
      pixels[i] = Math.round(sum / WEIGHT_SCALE);
      input[i] = Math.fround(pixels[i] / 255) * 2 - 1;
    }
  }
  return { pixels, input };
}
