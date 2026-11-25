import { expect, test } from '@playwright/test';
import { ART_UNIT, BIRD_HEIGHT, Flight, PIPE_GAP, PIPE_SPEED, PIPE_WIDTH, type FlightSound } from '../src/flight';

function mask(width: number, height: number, opaque = 1) {
  return { width, height, pixels: new Uint8Array(width * height).fill(opaque) };
}

test('opening jump and later flaps preserve the reference arcs', () => {
  for (const [flapAgain, returnFrame, rise] of [[false, 68, 0.070557], [true, 76, 0.088135]] as const) {
    const flight = new Flight(mask(34, 24), mask(52, 256), () => {});
    const start = flight.y;
    let apex = start;
    flight.flap();
    if (flapAgain) flight.flap();
    for (let frame = 0; frame < returnFrame; frame++) {
      flight.advance(1 / 120);
      apex = Math.min(apex, flight.y);
    }
    expect(start - apex).toBeCloseTo(rise, 5);
    expect(flight.y).toBeCloseTo(start, 8);
  }
});

test('ready poses, opening tilt, gravity, and terminal speed match the reference', () => {
  const flight = new Flight(mask(34, 24), mask(52, 256), () => {});
  flight.advance(6 / 30);
  expect(flight.y / ART_UNIT).toBeCloseTo(272.5);
  expect(flight.wingFrame).toBe(0);
  flight.advance(8 / 30);
  expect(flight.y / ART_UNIT).toBeCloseTo(286.5);
  expect(flight.wingFrame).toBe(1);
  flight.advance(16 / 30);
  expect(flight.y / ART_UNIT).toBeCloseTo(254.5);
  flight.advance(2 / 30);

  const openingY = flight.y;
  flight.flap();
  flight.advance(1 / 30);
  const firstY = flight.y;
  expect(flight.angle).toBeCloseTo(-20);
  flight.advance(1 / 30);
  expect(flight.angle).toBeCloseTo(-17);
  expect((flight.y - 2 * firstY + openingY) / ART_UNIT).toBeCloseTo(1);

  flight.advance(0.65);
  const fallingY = flight.y;
  flight.advance(0.1);
  expect((flight.y - fallingY) / ART_UNIT).toBeCloseTo(30);
});

test('the opening pipe layout and gap proportions match the reference', () => {
  const layout = [0, 0.99999, 0.5];
  const flight = new Flight(mask(34, 24), mask(52, 256), () => {}, () => layout.shift() ?? 0.5);
  flight.resize(4);
  flight.flap();
  expect(flight.pipes.slice(0, 5).map(pipe => pipe.x / ART_UNIT)).toEqual([396, 578, 775, 970, 1165]);
  expect(flight.pipes.slice(0, 3).map(pipe => pipe.gapTop / ART_UNIT)).toEqual([80, 201, 141]);
  expect(PIPE_GAP / BIRD_HEIGHT).toBe(5);
  expect(PIPE_WIDTH / ART_UNIT).toBe(52);
});

test('pipes and ground stay in step through flight and stop together on impact', () => {
  const flight = new Flight(mask(34, 24), mask(52, 256), () => {});
  flight.advance(0.25);
  const startOffset = flight.floorDistance;
  expect(startOffset).toBeCloseTo(PIPE_SPEED * 0.25);
  flight.flap();
  flight.advance(0.4);
  expect(flight.distance).toBeCloseTo(PIPE_SPEED * 0.4);
  expect(flight.floorDistance - flight.distance).toBeCloseTo(startOffset, 12);
  flight.advance(1);
  expect(flight.phase).toBe('landed');
  const stopped = [flight.distance, flight.floorDistance];
  flight.advance(0.5);
  expect([flight.distance, flight.floorDistance]).toEqual(stopped);
});

const flapTimes = [288, 917, 1550, 2183, 2817, 3450, 4083, 4717, 5350, 5983]
  .map(milliseconds => milliseconds / 1000);
const checkpoints = [0.1, 0.85, 1.45, 2.55, 4.45, 6.6];
const timeline = [
  ...flapTimes.map(time => ({ time, flap: true })),
  ...checkpoints.map(time => ({ time, flap: false })),
].sort((a, b) => a.time - b.time);

function replay(frameTimes: number[], pipeAlpha = 1) {
  const events: { sound: FlightSound; seconds: number }[] = [];
  const heights: number[] = [];
  const flight = new Flight(mask(34, 24), mask(52, 256, pipeAlpha), sound => {
    if (sound !== 'wing') events.push({ sound, seconds: flight.distance / PIPE_SPEED });
  }, () => 0.5);
  flight.resize(390 / 844);
  flight.flap();

  let clock = 0;
  let input = 0;
  for (let frame = 0; clock < 8; frame++) {
    const next = Math.min(clock + frameTimes[frame % frameTimes.length], 8);
    while (input < timeline.length && timeline[input].time <= next) {
      const { time, flap } = timeline[input++];
      flight.advance(time - clock);
      clock = time;
      if (flap) flight.flap();
      else heights.push(flight.y);
    }
    flight.advance(next - clock);
    clock = next;
  }
  return { flight, events, heights };
}

test('one layout and input trace produces the same points and crash across cadences', () => {
  const baseline = replay([1 / 60]);
  const soundOrder = ['point', 'point', 'point', 'point', 'hit', 'fall'];
  expect(baseline.events.map(event => event.sound)).toEqual(soundOrder);
  expect(baseline.events[0].seconds).toBeCloseTo(2.64, 2);

  for (const frames of [[1 / 120], [0.008, 0.018, 0.007, 0.076, 0.015]]) {
    const { flight, events, heights } = replay(frames);
    expect(flight.score).toBe(4);
    expect(flight.phase).toBe('landed');
    expect(events.map(event => event.sound)).toEqual(soundOrder);
    events.forEach((event, index) => {
      expect(Math.abs(event.seconds - baseline.events[index].seconds)).toBeLessThan(1 / 240 + 0.0001);
    });
    heights.forEach((height, index) => expect(height).toBeCloseTo(baseline.heights[index], 8));
  }

  const transparent = replay([1 / 60], 0);
  expect(transparent.events.map(event => event.sound)).toEqual([...soundOrder.slice(0, 4), 'hit']);
  expect(transparent.flight.phase).toBe('landed');
});

test('widening the viewport reveals more course without moving the bird or next pipe', () => {
  const flight = new Flight(mask(34, 24), mask(52, 256), () => {}, () => 0.5);
  flight.resize(390 / 844);
  flight.flap();
  flight.advance(0.25);
  const { distance, y } = flight;
  const nextPipe = flight.pipes[0];
  const pipeCount = flight.pipes.length;

  flight.resize(844 / 390);
  expect(flight.pipes.length).toBeGreaterThan(pipeCount);
  expect(flight.y).toBe(y);
  expect(flight.distance).toBe(distance);
  expect(flight.pipes[0]).toBe(nextPipe);
});
