import { simd } from 'wasm-feature-detect';
import encodeWebp, { init as initWebp } from '@jsquash/webp/encode.js';
import webpEncSimdWasmUrl from '@jsquash/webp/codec/enc/webp_enc_simd.wasm?url';
import webpEncWasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url';

let initPromise: Promise<void> | null = null;

async function ensureEncoderReady(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const useSimd = await simd().catch(() => false);
      const wasmUrl = useSimd ? webpEncSimdWasmUrl : webpEncWasmUrl;
      const res = await fetch(wasmUrl);
      if (!res.ok) {
        throw new Error(`Failed to fetch WebP WASM (${res.status}): ${wasmUrl}`);
      }
      const bytes = await res.arrayBuffer();
      const module = await WebAssembly.compile(bytes);
      // @jsquash/webp/encode.js accepts a compiled WebAssembly.Module as its first arg
      await (initWebp as unknown as (m: WebAssembly.Module) => Promise<unknown>)(module);
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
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
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('PNG decode failed'));
      img.src = objUrl;
    });
    width = img.naturalWidth;
    height = img.naturalHeight;
    drawSource = img;
    cleanup = () => URL.revokeObjectURL(objUrl);
  }

  try {
    const canvas = document.createElement('canvas');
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
    cleanup();
  }
}

export async function encodePngBase64ToWebpBase64(
  pngBase64: string,
  quality: number
): Promise<string> {
  await ensureEncoderReady();
  const imageData = await decodePngBase64ToImageData(pngBase64);
  const clampedQuality = Math.max(1, Math.min(100, Math.round(quality || 92)));
  const webpBuffer = await encodeWebp(imageData, {
    quality: clampedQuality,
    alpha_quality: 100,
    lossless: clampedQuality >= 100 ? 1 : 0,
  });
  return uint8ToBase64(new Uint8Array(webpBuffer));
}

export function installMacWebpHelper(): void {
  const win = window as unknown as {
    __msEncodeWebpFromPngBase64?: (pngBase64: string, quality: number) => Promise<string>;
  };
  win.__msEncodeWebpFromPngBase64 = encodePngBase64ToWebpBase64;
}
