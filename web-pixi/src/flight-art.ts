import { Assets, Rectangle, Texture } from 'pixi.js';
import atlasUrl from './assets/flight/atlas.png?url';
import dayBankUrl from './assets/flight/bank-day.png?url';
import nightBankUrl from './assets/flight/bank-night.png?url';
import daySkyUrl from './assets/flight/wetlands-day.png?url';
import nightSkyUrl from './assets/flight/wetlands-night.png?url';
import type { HitMask } from './flight';

function load(url: string): Promise<Texture> {
  return Assets.load<Texture>({ src: url, parser: 'texture', data: { scaleMode: 'nearest' } });
}

function readMask(texture: Texture): HitMask {
  const { x, y, width, height } = texture.frame;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.drawImage(texture.source.resource as CanvasImageSource, x, y, width, height, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const pixels = new Uint8Array(width * height);
  for (let index = 0; index < pixels.length; index++) {
    pixels[index] = Number(data[index * 4 + 3] > 0);
  }
  return { width, height, pixels };
}

export async function loadFlightArt() {
  const [atlas, skyDay, skyNight, bankDay, bankNight] = await Promise.all([
    load(atlasUrl), load(daySkyUrl), load(nightSkyUrl), load(dayBankUrl), load(nightBankUrl),
  ]);
  const region = (x: number, y: number, width: number, height: number) =>
    new Texture({ source: atlas.source, frame: new Rectangle(x, y, width, height) });

  const birds = [0, 1, 2].map(color =>
    [0, 1, 2].map(wing => region(wing * 36, color * 26, 34, 24)),
  );
  const pipes = [region(0, 80, 52, 256), region(54, 80, 52, 256)];
  const digits = Array.from({ length: 10 }, (_, digit) =>
    region((digit % 8) * 16, 336 + Math.floor(digit / 8) * 20, 14, 18),
  );
  return {
    birds, pipes, digits, skies: [skyDay, skyNight], banks: [bankDay, bankNight],
    birdMask: readMask(birds[0][1]),
    pipeMask: readMask(pipes[0]),
  };
}

export type FlightArt = Awaited<ReturnType<typeof loadFlightArt>>;
