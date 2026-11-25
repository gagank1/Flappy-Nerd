/// <reference lib="webworker" />
import { FaceDetector } from '@mediapipe/tasks-vision';
import type { EyeClassifier, EyeLogits } from './blink';
import { EYE_SIZE, eyeBoxes, prepareEye, type CropBox } from './eye-crop';

declare const self: DedicatedWorkerGlobalScope;

export type CameraRequest =
  | { type: 'init'; loaderUrl: string; wasmUrl: string; modelUrl: string;
      classifierUrl: string | null }
  | { type: 'track'; track: Transferable; mainTimeOrigin: number }
  | { type: 'orientation'; reference: ImageBitmap | null }
  | { type: 'frame'; frame: ImageBitmap; timeMs: number };

export type CameraReply =
  | { type: 'ready'; processorSupported: boolean }
  | { type: 'processor-unavailable'; message: string }
  | { type: 'request-orientation' }
  | { type: 'error'; message: string }
  | {
      type: 'result'; timeMs: number;
      preview: { face: ImageBitmap; left: Uint8Array; right: Uint8Array } | null;
      logits: EyeLogits | null;
    };

let detector: FaceDetector;
let classifyEyes: EyeClassifier = () => null;
let reference: ImageBitmap | null = null;
let orientation: { turns: number; mirrored: boolean; width: number; height: number } | undefined;
let awaitingReference = false;
const eyeCanvas = new OffscreenCanvas(1, 1);
const eyeContext = eyeCanvas.getContext('2d', { willReadFrequently: true })!;
const faceCanvas = new OffscreenCanvas(96, 96);
const faceContext = faceCanvas.getContext('2d')!;

function readEye(frame: ImageBitmap | OffscreenCanvas, box: CropBox) {
  const { x, y, width, height } = box;
  if (eyeCanvas.width < width) eyeCanvas.width = width;
  if (eyeCanvas.height < height) eyeCanvas.height = height;
  eyeContext.drawImage(frame, x, y, width, height, 0, 0, width, height);
  return prepareEye(eyeContext.getImageData(0, 0, width, height));
}

async function processFrame(frame: ImageBitmap | OffscreenCanvas, timeMs: number) {
  const { detections } = detector.detectForVideo(frame, timeMs);
  const result: Extract<CameraReply, { type: 'result' }> = {
    type: 'result', timeMs, preview: null, logits: null,
  };
  const face = detections.length === 1 ? detections[0] : undefined;
  if (face?.boundingBox && face.keypoints.length >= 2) {
    // BlazeFace reports anatomical right, then left, in unmirrored normalized coordinates.
    const frameWidth = frame.width, frameHeight = frame.height;
    const [right, left] = face.keypoints.map(p => ({ x: p.x * frameWidth, y: p.y * frameHeight }));
    const boxes = eyeBoxes(left, right, frameWidth, frameHeight);
    if (boxes.every(b => b.width > 0 && b.height > 0)) {
      const leftEye = readEye(frame, boxes[0]);
      const rightEye = readEye(frame, boxes[1]);
      const { originX, originY, width, height } = face.boundingBox;
      const scale = faceCanvas.width / Math.max(width, height);
      const w = width * scale, h = height * scale;
      faceContext.clearRect(0, 0, faceCanvas.width, faceCanvas.height);
      faceContext.drawImage(frame, originX, originY, width, height,
        (faceCanvas.width - w) / 2, (faceCanvas.height - h) / 2, w, h);
      result.logits = await classifyEyes(leftEye.input, rightEye.input);
      result.preview = { face: faceCanvas.transferToImageBitmap(), left: leftEye.pixels, right: rightEye.pixels };
    }
  }
  const preview = result.preview;
  self.postMessage(result, preview ? [preview.face, preview.left.buffer, preview.right.buffer] : []);
}

// Compare in a square coordinate system so the same rotation also works when
// the sensor and the HTML video have different dimensions.
function matchPreviewOrientation(frame: VideoFrame, preview: ImageBitmap, sample: OffscreenCanvasRenderingContext2D) {
  const size = sample.canvas.width;
  function luminance(image: VideoFrame | ImageBitmap) {
    sample.drawImage(image, 0, 0, size, size);
    const { data } = sample.getImageData(0, 0, size, size);
    return Float32Array.from({ length: size * size }, (_, i) =>
      (data[4 * i] + 2 * data[4 * i + 1] + data[4 * i + 2]) / 4);
  }
  const upright = luminance(preview), raw = luminance(frame);
  // A blank startup frame contains no orientation information. Retry with a fresh pair.
  if (Math.max(...upright) - Math.min(...upright) < 8 || Math.max(...raw) - Math.min(...raw) < 8) return;
  let bestError = Infinity;
  let match;
  for (let turns = 0; turns < 4; turns++) {
    for (const mirrored of [false, true]) {
      let error = 0;
      for (let i = 0; i < upright.length; i++) {
        let x = i % size, y = Math.floor(i / size);
        for (let t = 0; t < turns; t++) [x, y] = [y, size - 1 - x];
        if (mirrored) x = size - 1 - x;
        error += Math.abs(upright[i] - raw[y * size + x]);
      }
      if (error < bestError) {
        bestError = error;
        match = { turns, mirrored, width: preview.width, height: preview.height };
      }
    }
  }
  return match;
}

async function readTrack(track: Transferable, mainTimeOrigin: number) {
  type CameraFrame = VideoFrame & { rotation?: number; flip?: boolean };
  let reader: ReadableStreamDefaultReader<CameraFrame> | undefined;
  let first: ReadableStreamReadResult<CameraFrame>;
  try {
    const init = { track, maxBufferSize: 1 };
    const processor = new MediaStreamTrackProcessor(init);
    reader = processor.readable.getReader();
    first = await reader.read();
    if (first.done) throw new Error('The camera processor supplied no frames.');
  } catch (error) {
    reader?.releaseLock();
    if (typeof MediaStreamTrack !== 'undefined' && track instanceof MediaStreamTrack) track.stop();
    self.postMessage({ type: 'processor-unavailable', message: String(error) } satisfies CameraReply);
    return;
  }
  // WebKit ignores the source rectangle in drawImage(VideoFrame, ...).
  // Draw the whole frame once so face detection and both crops share the same pixels.
  const surface = new OffscreenCanvas(1, 1);
  const context = surface.getContext('2d')!;
  const sample = new OffscreenCanvas(24, 24).getContext('2d', { willReadFrequently: true })!;
  let sourceWidth = 0, sourceHeight = 0;
  let sourceRotation: number | undefined, sourceFlip: boolean | undefined;
  let nextReferenceTime = 0;
  const originOffset = performance.timeOrigin - mainTimeOrigin;
  let previousTimestamp = -Infinity;
  try {
    for (let current: ReadableStreamReadResult<CameraFrame> = first; !current.done; current = await reader.read()) {
      const frame = current.value;
      try {
        if (frame.timestamp <= previousTimestamp) continue;
        previousTimestamp = frame.timestamp;
        if (frame.displayWidth !== sourceWidth || frame.displayHeight !== sourceHeight ||
            frame.rotation !== sourceRotation || frame.flip !== sourceFlip) {
          sourceWidth = frame.displayWidth;
          sourceHeight = frame.displayHeight;
          sourceRotation = frame.rotation;
          sourceFlip = frame.flip;
          orientation = undefined;
        }
        if (reference) {
          orientation = matchPreviewOrientation(frame, reference, sample);
          nextReferenceTime = orientation ? 0 : performance.now() + 200;
          reference.close();
          reference = null;
        }
        if (!orientation) {
          if (!awaitingReference && performance.now() >= nextReferenceTime) {
            awaitingReference = true;
            self.postMessage({ type: 'request-orientation' } satisfies CameraReply);
          }
          continue;
        }
        const timeMs = originOffset + performance.now();
        if (surface.width !== orientation.width) surface.width = orientation.width;
        if (surface.height !== orientation.height) surface.height = orientation.height;
        context.setTransform(surface.width, 0, 0, surface.height, surface.width / 2, surface.height / 2);
        context.rotate(orientation.turns * Math.PI / 2);
        if (orientation.mirrored) context.scale(-1, 1);
        context.drawImage(frame, -0.5, -0.5, 1, 1);
        await processFrame(surface, timeMs);
      } finally {
        frame.close();
      }
    }
    throw new Error('The camera track ended.');
  } finally {
    reader.releaseLock();
  }
}

self.onmessage = async ({ data }: MessageEvent<CameraRequest>) => {
  try {
    if (data.type === 'init') {
      detector = await FaceDetector.createFromOptions({
        wasmLoaderPath: data.loaderUrl, wasmBinaryPath: data.wasmUrl,
      }, {
        baseOptions: { modelAssetPath: data.modelUrl, delegate: 'CPU' },
        canvas: new OffscreenCanvas(1, 1),
        runningMode: 'VIDEO',
      });
      if (data.classifierUrl) {
        const { loadEyeClassifier } = await import('./eye-classifier');
        classifyEyes = await loadEyeClassifier(data.classifierUrl, EYE_SIZE);
      }
      self.postMessage({ type: 'ready', processorSupported: typeof MediaStreamTrackProcessor === 'function' } satisfies CameraReply);
    } else if (data.type === 'orientation') {
      reference?.close();
      reference = data.reference;
      orientation = undefined;
      awaitingReference = false;
    } else if (data.type === 'track') {
      await readTrack(data.track, data.mainTimeOrigin);
    } else {
      try {
        await processFrame(data.frame, data.timeMs);
      } finally {
        data.frame.close();
      }
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error) } satisfies CameraReply);
  }
};
