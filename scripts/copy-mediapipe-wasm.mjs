import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const srcWasm = resolve(rootDir, 'node_modules/@mediapipe/tasks-vision/wasm');
const destWasm = resolve(rootDir, 'public/mediapipe/wasm');

if (existsSync(srcWasm)) {
  mkdirSync(destWasm, { recursive: true });
  cpSync(srcWasm, destWasm, { recursive: true });
  console.log('[setup] Copied MediaPipe WASM runtime to public/mediapipe/wasm');
} else {
  console.warn('[setup] @mediapipe/tasks-vision/wasm not found; skipping WASM copy');
}
