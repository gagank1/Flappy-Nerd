import loaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import { dependencies } from '../package.json';
import modelPath from './assets/blaze_face_short_range.tflite?url';
import fp32Path from './assets/blinknet-fp32.onnx?url';
import { BlinkGate, DEFAULT_CLOSED_PROBABILITY, MAX_FRAME_AGE_MS } from './blink';
import type { CameraReply, CameraRequest } from './camera.worker';
import { EYE_SIZE } from './eye-crop';
import './camera.css';

const wasmUrl = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${dependencies['@mediapipe/tasks-vision']}/wasm/vision_wasm_module_internal.wasm`;

function eyePreview(id: string) {
  const ctx = (document.getElementById(id) as HTMLCanvasElement).getContext('2d')!;
  const image = ctx.createImageData(EYE_SIZE, EYE_SIZE);
  image.data.fill(255);
  return (pixels: Uint8Array) => {
    for (let i = 0; i < pixels.length; i++) {
      const p = 4 * i;
      image.data[p] = image.data[p + 1] = image.data[p + 2] = pixels[i];
    }
    ctx.putImageData(image, 0, 0);
  };
}

export function bindCamera(onBlink: () => void, unlockAudio: () => void) {
  const params = new URLSearchParams(location.search);
  const capturePreference = params.get('capture');
  const requestedCutoff = Number(params.get('closed'));
  const cutoff = requestedCutoff > 0.3 && requestedCutoff < 1 ? requestedCutoff : DEFAULT_CLOSED_PROBABILITY;
  const previewOnly = params.get('blink') === 'off';
  const replayPath = params.get('replay');
  const enable = document.getElementById('camera-enable') as HTMLButtonElement;
  const stopButton = document.getElementById('camera-stop') as HTMLButtonElement;
  const tools = document.querySelector<HTMLElement>('.camera-tools')!;
  const status = document.getElementById('camera-status')!;
  const previewStatus = document.getElementById('preview-status')!;
  const panel = document.getElementById('camera-panel')!;
  const toggle = document.getElementById('camera-toggle') as HTMLButtonElement;
  const overlay = document.getElementById('game-overlay')!;
  const previews = document.getElementById('camera-previews')!;
  const video = document.getElementById('camera-source') as HTMLVideoElement;
  const face = document.getElementById('face-preview') as HTMLCanvasElement;
  let active: AbortController | undefined;

  function setPreview(open: boolean) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide camera preview' : 'Show camera preview';
  }

  function setStatus(message: string) {
    if (status.textContent === message) return;
    status.textContent = previewStatus.textContent = message;
  }

  function stop(message = '') {
    active?.abort();
    active = undefined;
    enable.hidden = false;
    tools.hidden = true;
    setPreview(false);
    setStatus(message);
    previews.hidden = true;
  }

  function fail(error: unknown) {
    if (error instanceof DOMException && error.name === 'NotAllowedError') {
      stop('Camera access was denied. Allow camera access in your browser and try again.');
    } else if (error instanceof DOMException && error.name === 'NotFoundError') {
      stop('No camera is available.');
    } else {
      stop(error instanceof Error ? error.message : String(error));
    }
  }

  async function start() {
    if (active) return;
    const session = new AbortController();
    active = session;
    const { signal } = session;
    const gate = new BlinkGate(cutoff);
    let stream: MediaStream | undefined;
    let worker: Worker | undefined;
    let orientationRevision = 0;
    let orientationChangedAt = -Infinity;
    function invalidateOrientation() {
      if (!directCapture) return;
      orientationRevision++;
      orientationChangedAt = performance.now();
      gate.update(null, orientationChangedAt);
      previews.classList.remove('tracking');
      worker?.postMessage({ type: 'orientation', reference: null } satisfies CameraRequest);
    }
    let callbackId: number | undefined;
    let busy = false;
    let directCapture = false;
    let lastPresented = -1, lastTime = -1;

    function useCallbacks(reason?: string) {
      directCapture = false;
      if (reason && capturePreference === 'processor') { fail(new Error(reason)); return; }
      if (!video.requestVideoFrameCallback) { fail(new Error(reason ?? 'Video frame callbacks are unavailable.')); return; }
      callbackId = video.requestVideoFrameCallback(onFrame);
    }

    signal.addEventListener('abort', () => {
      if (callbackId !== undefined) video.cancelVideoFrameCallback(callbackId);
      worker?.terminate();
      stream?.getTracks().forEach(track => track.stop());
      video.pause();
      if (replayPath) {
        video.removeAttribute('src');
        video.load();
      } else {
        video.srcObject = null;
      }
    }, { once: true });

    function onFrame(now: number, metadata: VideoFrameCallbackMetadata) {
      if (signal.aborted) return;
      callbackId = video.requestVideoFrameCallback(onFrame);
      // WebKit can report mediaTime = 0 for every frame of a live stream.
      // The compositor's frame number identifies new input and its clock is monotonic.
      if (metadata.presentedFrames === lastPresented) return;
      const timeMs = metadata.presentationTime > lastTime && metadata.presentationTime > 0
        ? metadata.presentationTime : now;
      if (timeMs <= lastTime) return;
      lastTime = timeMs;
      lastPresented = metadata.presentedFrames;
      if (busy) return;
      busy = true;
      createImageBitmap(video).then(frame => {
        if (signal.aborted) {
          frame.close();
          return;
        }
        worker!.postMessage({ type: 'frame', frame, timeMs } satisfies CameraRequest, [frame]);
      }).catch(error => { if (!signal.aborted) fail(error); });
    }

    try {
      enable.hidden = true;
      tools.hidden = false;
      if (!window.isSecureContext) throw new Error('Open the game over HTTPS to use the camera.');
      if ((!replayPath && !navigator.mediaDevices?.getUserMedia) || !window.createImageBitmap || !window.OffscreenCanvas) {
        throw new Error('Camera preview requires a browser with video-frame and worker canvas support.');
      }
      const replayUrl = replayPath ? new URL(replayPath, location.href) : null;
      if (replayUrl) {
        if (replayUrl.origin !== location.origin) throw new Error('The replay must be served alongside the game.');
      } else {
        setStatus('Waiting for camera access…');
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
        });
        if (signal.aborted) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        const track = stream.getVideoTracks()[0];
        track.addEventListener('ended', () => stop('Camera disconnected.'), { signal });
      }
      previews.hidden = false;
      previews.classList.remove('tracking');
      if (stream) {
        video.srcObject = stream;
        await video.play();
      }
      if (signal.aborted) return;
      const faceContext = face.getContext('2d')!;
      const drawLeft = eyePreview('left-eye'), drawRight = eyePreview('right-eye');
      setStatus('Loading camera controls…');
      worker = new Worker(new URL('./camera.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = event => { if (!signal.aborted) fail(new Error(event.message || 'The camera worker stopped.')); };
      worker.onmessage = ({ data }: MessageEvent<CameraReply>) => {
        if (signal.aborted) {
          if (data.type === 'result') data.preview?.face.close();
          return;
        }
        if (data.type === 'error') { fail(new Error(data.message)); return; }
        if (data.type === 'processor-unavailable') { useCallbacks(data.message); return; }
        if (data.type === 'request-orientation') {
          const revision = orientationRevision;
          gate.update(null, performance.now());
          previews.classList.remove('tracking');
          setStatus('Aligning camera preview…');
          createImageBitmap(video).then(reference => {
            if (signal.aborted || revision !== orientationRevision) { reference.close(); return; }
            worker!.postMessage({ type: 'orientation', reference } satisfies CameraRequest, [reference]);
          }).catch(error => { if (!signal.aborted) fail(error); });
          return;
        }
        if (data.type === 'ready') {
          setStatus('Starting camera controls…');
          if (stream && capturePreference !== 'callback' && data.processorSupported) {
            const track = stream.getVideoTracks()[0];
            const Handle = (window as Window & { MediaStreamTrackHandle?: new (track: MediaStreamTrack) => Transferable }).MediaStreamTrackHandle;
            let source: Transferable | undefined;
            try {
              source = Handle ? new Handle(track) : track.clone();
              worker!.postMessage({ type: 'track', track: source, mainTimeOrigin: performance.timeOrigin } satisfies CameraRequest, [source]);
              directCapture = true;
              video.addEventListener('resize', invalidateOrientation, { signal });
              screen.orientation?.addEventListener('change', invalidateOrientation, { signal });
            } catch (error) {
              if (source instanceof MediaStreamTrack) source.stop();
              useCallbacks(String(error));
            }
          } else {
            useCallbacks(stream && !data.processorSupported ? 'Track processing is unavailable in this browser’s camera worker.' : undefined);
          }
          if (signal.aborted) return;
          if (replayUrl) {
            video.src = replayUrl.href;
            video.play().catch(error => { if (!signal.aborted) fail(error); });
          }
          return;
        }
        busy = false;
        if (directCapture && data.timeMs <= orientationChangedAt) { data.preview?.face.close(); return; }
        previews.classList.toggle('tracking', Boolean(data.preview));
        if (!panel.hidden) {
          if (data.preview) {
            faceContext.drawImage(data.preview.face, 0, 0, face.width, face.height);
            drawLeft(data.preview.left);
            drawRight(data.preview.right);
          } else if (video.videoWidth && video.videoHeight) {
            const scale = Math.min(face.width / video.videoWidth, face.height / video.videoHeight);
            const w = video.videoWidth * scale, h = video.videoHeight * scale;
            faceContext.clearRect(0, 0, face.width, face.height);
            faceContext.drawImage(video, (face.width - w) / 2, (face.height - h) / 2, w, h);
          }
        }
        data.preview?.face.close();
        if (!data.preview) setStatus('Center one face in the camera.');
        else if (replayUrl) setStatus('Camera replay');
        else if (!data.logits) setStatus('Eye crops live');
        else if (overlay.dataset.phase === 'landed') setStatus('Blink to try again');
        else if (overlay.dataset.phase === 'ready') setStatus('Blink to start');
        else setStatus('Blink to flap');
        const freshScores = data.preview && performance.now() - data.timeMs <= MAX_FRAME_AGE_MS ? data.logits : null;
        if (!replayUrl && gate.update(freshScores, data.timeMs)) onBlink();
      };
      const absolute = (path: string) => new URL(path, document.baseURI).href;
      worker.postMessage({
        type: 'init', loaderUrl: absolute(loaderPath), wasmUrl, modelUrl: absolute(modelPath),
        classifierUrl: previewOnly ? null : absolute(fp32Path),
      } satisfies CameraRequest);
    } catch (error) {
      if (!signal.aborted) fail(error);
    }
  }

  if (previewOnly) enable.textContent = 'Preview camera';
  enable.addEventListener('click', () => {
    unlockAudio();
    void start();
  });
  toggle.addEventListener('click', () => setPreview(panel.hidden));
  stopButton.addEventListener('click', () => stop());
  enable.hidden = false;
  document.addEventListener('visibilitychange', () => { if (document.hidden && active) stop(); });
  window.addEventListener('pagehide', () => { if (active) stop(); });
}
