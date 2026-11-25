import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { BlinkGate } from '../src/blink';
import { eyeBoxes, prepareEye } from '../src/eye-crop';

const open = [-2, -2] as const;
const closed = [3, 3] as const;

test('only a fresh bilateral closure after reopening can flap', () => {
  const gate = new BlinkGate();
  const steps = [
    [0, closed], [30, closed], [60, open], [90, [-2, 3]], [120, closed],
    [120, closed], [150, closed], [180, closed], [210, open], [240, closed],
    [270, closed], [300, closed], [430, closed], [460, open], [490, closed], [520, closed],
  ] as const;
  expect(steps.filter(([t, scores]) => gate.update(scores, t)).map(([t]) => t)).toEqual([120, 490]);
});

test('loss, invalid scores and a long frame gap require open eyes again', () => {
  const gate = new BlinkGate();
  for (const [time, scores] of [
    [0, open], [30, [-2, 3]], [60, null], [90, closed], [120, closed],
    [150, open], [180, open], [400, closed], [430, closed],
    [460, open], [490, [NaN, 0]], [520, closed], [550, closed],
  ] as const) expect(gate.update(scores, time)).toBe(false);
  expect(gate.update(open, 580)).toBe(false);
  expect(gate.update(closed, 610)).toBe(true);
  expect(gate.update(closed, 640)).toBe(false);
});

test('one high-confidence bilateral frame can jump after reopening', () => {
  const gate = new BlinkGate(0.9);
  const high = [3, 3] as const;
  expect(gate.update(high, 0)).toBe(false);
  expect(gate.update(open, 30)).toBe(false);
  expect(gate.update([3, -2], 60)).toBe(false);
  expect(gate.update([2, 2], 90)).toBe(false);
  expect(gate.update(high, 120)).toBe(true);
  expect(gate.update(high, 150)).toBe(false);
  expect(gate.update(open, 180)).toBe(false);
  expect(gate.update(high, 210)).toBe(false);
  expect(gate.update(high, 390)).toBe(false);
  expect(gate.update(open, 420)).toBe(false);
  expect(gate.update(high, 450)).toBe(true);
});

// Reference tensors from BlinkNet data.py crop_eye() and eval_transform(64)
// applied to the same integer-valued RGB pattern. Includes up/downsampling and clipping.
for (const [cx, cy, distance, expected] of [
  [89, 64, 87.5, '22785022c851fb7bfbc80cbc8ecf2c8a62b11dd788f098f2041e03c7d025af5f'],
  [9, 12, 35, '5a6dcec2be543457b505810196a922477e32764435567d047449e23f27ac3a84'],
  [148, 85, 100, '168446595b9b1973491748f5c1d20cb4fbda2e5f7ffeb4adce40eab84a9d45f1'],
  [14, 10, 120, '60c4697bf2b8d8bd50c8ce38947cfa3cf59486d4eca78230c69f3035390d3d72'],
] as const) {
  test(`64×64 input matches PyTorch at (${cx}, ${cy})`, () => {
    const [box] = eyeBoxes({ x: cx, y: cy }, { x: cx + distance, y: cy }, 179, 121);
    const data = new Uint8ClampedArray(box.width * box.height * 4);
    for (let i = 0; i < data.length / 4; i++) {
      const x = box.x + i % box.width, y = box.y + Math.floor(i / box.width);
      data.set([(x * 19 + y * 13) % 256, (x * 7 + y * 29) % 256, (x * 31 + y * 3) % 256, 255], i * 4);
    }
    const { input, pixels } = prepareEye({ data, width: box.width, height: box.height });
    expect(createHash('sha256').update(Buffer.from(input.buffer)).digest('hex')).toBe(expected);
    expect(Array.from(pixels, p => Math.fround(Math.fround(p / 255) * 2 - 1))).toEqual(Array.from(input));
  });
}
