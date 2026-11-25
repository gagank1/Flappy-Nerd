import loaderPath from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import { dependencies } from '../package.json';
import type { EyeClassifier } from './blink';

export async function loadEyeClassifier(modelUrl: string, eyeSize: number): Promise<EyeClassifier> {
  const { env, InferenceSession, Tensor } = await import('onnxruntime-web/wasm');
  env.wasm.numThreads = 1;
  env.wasm.wasmPaths = {
    mjs: new URL(loaderPath, self.location.href).href,
    wasm: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${dependencies['onnxruntime-web']}/dist/ort-wasm-simd-threaded.wasm`,
  };
  const session = await InferenceSession.create(modelUrl, {
    executionProviders: ['wasm'],
    freeDimensionOverrides: { batch: 2 },
  });
  const eyePixels = eyeSize * eyeSize;
  const batch = new Float32Array(2 * eyePixels);
  const input = new Tensor('float32', batch, [2, 1, eyeSize, eyeSize]);

  // The camera worker processes one frame at a time. Both eyes share one inference call.
  return async (left, right) => {
    batch.set(left);
    batch.set(right, eyePixels);
    const { logit } = await session.run({ input });
    const scores = logit.data as Float32Array;
    return [scores[0], scores[1]];
  };
}
