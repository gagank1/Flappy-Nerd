import { defineConfig } from 'vite';

const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  base: './',
  build: { license: { fileName: 'THIRD-PARTY-NOTICES.txt' } },
  // Use the ONNX Runtime entry point with a separate loader so Vite leaves the WASM on the CDN.
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm'] },
  // Discover the lazy worker dependency before the first camera session can trigger a dev reload.
  optimizeDeps: { include: ['@mediapipe/tasks-vision', 'onnxruntime-web/wasm'] },
  worker: { format: 'es' },
});
