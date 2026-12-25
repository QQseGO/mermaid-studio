import { simd } from 'wasm-feature-detect';
import encodeWebp, { init as initWebp } from '@jsquash/webp/encode.js';
import webpEncSimdWasmUrl from '@jsquash/webp/codec/enc/webp_enc_simd.wasm?url';
import webpEncWasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url';

const WORKER_IDLE_MS = 15_000;

interface WorkerPending {
  resolve: (buf: ArrayBuffer) => void;
  reject: (err: Error) => void;
}

interface WorkerResponse {
  id: number;
  buffer?: ArrayBuffer;
  error?: string;
}

let workerInstance: Worker | null = null;
let workerIdleTimer: number | null = null;
let workerReqSeq = 0;
const workerPending = new Map<number, WorkerPending>();
let mainInitPromise: Promise<void> | null = null;

function clearWorkerIdleTimer(): void {
  if (workerIdleTimer !== null) {
    window.clearTimeout(workerIdleTimer);
    workerIdleTimer = null;
  }
}

function terminateWorker(): void {
  clearWorkerIdleTimer();
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
}

function scheduleWorkerIdleTerminate(): void {
  clearWorkerIdleTimer();
  if (workerPending.size > 0) return;
  workerIdleTimer = window.setTimeout(() => {
    if (workerPending.size === 0) {
      terminateWorker();
    }
  }, WORKER_IDLE_MS);
}

function getOrCreateWorker(): Worker {
  if (workerInstance) {
    clearWorkerIdleTimer();
    return workerInstance;
  }
  const w = new Worker(new URL('./webpWorker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (evt: MessageEvent<WorkerResponse>) => {
    const { id, buffer, error } = evt.data;
    const entry = workerPending.get(id);
    if (!entry) return;
    workerPending.delete(id);
    if (error || !buffer) {
      entry.reject(new Error(error || 'WebP worker returned empty buffer'));
    } else {
      entry.resolve(buffer);
    }
    scheduleWorkerIdleTerminate();
  };
  w.onerror = (evt) => {
    const err = new Error(evt.message || 'WebP worker crashed');
    for (const [, entry] of workerPending) {
      entry.reject(err);
    }
    workerPending.clear();
    terminateWorker();
  };
  workerInstance = w;
  return w;
}

async function encodeViaWorker(imageData: ImageData, quality: number): Promise<ArrayBuffer> {
  const w = getOrCreateWorker();
  const id = ++workerReqSeq;
  const view = imageData.data;
  const ownedBuffer =
    view.byteOffset === 0 && view.byteLength === view.buffer.byteLength
      ? (view.buffer as ArrayBuffer)
      : (view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer);

  return new Promise<ArrayBuffer>((resolve, reject) => {
    workerPending.set(id, { resolve, reject });
    try {
      w.postMessage(
        { id, buffer: ownedBuffer, width: imageData.width, height: imageData.height, quality },
        [ownedBuffer]
      );
    } catch (err) {
      workerPending.delete(id);
      scheduleWorkerIdleTerminate();
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function ensureMainEncoderReady(): Promise<void> {
  if (!mainInitPromise) {
    mainInitPromise = (async () => {
      const useSimd = await simd().catch(() => false);
      const wasmUrl = useSimd ? webpEncSimdWasmUrl : webpEncWasmUrl;
      const res = await fetch(wasmUrl);
      if (!res.ok) {
        throw new Error(`Failed to fetch WebP WASM (${res.status}): ${wasmUrl}`);
      }
      const bytes = await res.arrayBuffer();
      const module = await WebAssembly.compile(bytes);
      await (initWebp as unknown as (m: WebAssembly.Module) => Promise<unknown>)(module);
    })().catch((err) => {
      mainInitPromise = null;
      throw err;
    });
  }
  return mainInitPromise;
}

async function encodeOnMainThread(imageData: ImageData, quality: number): Promise<ArrayBuffer> {
  await ensureMainEncoderReady();
  const clampedQuality = Math.max(1, Math.min(100, Math.round(quality || 92)));
  return encodeWebp(imageData, {
    quality: clampedQuality,
    alpha_quality: 100,
    lossless: clampedQuality >= 100 ? 1 : 0,
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(''));
}

async function decodePngBase64ToImageData(pngBase64: string): Promise<ImageData> {
  const bin = atob(pngBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'image/png' });

  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource;
  let cleanup: () => void = () => undefined;

  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob, {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
    width = bmp.width;
    height = bmp.height;
    drawSource = bmp;
    cleanup = () => bmp.close();
  } else {
    const objUrl = URL.createObjectURL(blob);
    cleanup = () => URL.revokeObjectURL(objUrl);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('PNG decode failed'));
        img.src = objUrl;
      });
      width = img.naturalWidth;
      height = img.naturalHeight;
      drawSource = img;
    } catch (err) {
      cleanup();
      throw err;
    }
  }

  const canvas = document.createElement('canvas');
  try {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Cannot create 2D canvas context');
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(drawSource, 0, 0);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    cleanup();
  }
}

export async function encodePngBase64ToWebpBase64(
  pngBase64: string,
  quality: number
): Promise<string> {
  const imageData = await decodePngBase64ToImageData(pngBase64);
  const clampedQuality = Math.max(1, Math.min(100, Math.round(quality || 92)));
  let webpBuffer: ArrayBuffer;
  if (typeof Worker !== 'undefined') {
    try {
      webpBuffer = await encodeViaWorker(imageData, clampedQuality);
    } catch {
      // Smooth fallback if Module Worker is unavailable or blocked
      webpBuffer = await encodeOnMainThread(imageData, clampedQuality);
    }
  } else {
    webpBuffer = await encodeOnMainThread(imageData, clampedQuality);
  }
  return uint8ToBase64(new Uint8Array(webpBuffer));
}

export function installMacWebpHelper(): void {
  const win = window as unknown as {
    __msEncodeWebpFromPngBase64?: (pngBase64: string, quality: number) => Promise<string>;
  };
  win.__msEncodeWebpFromPngBase64 = encodePngBase64ToWebpBase64;
}
