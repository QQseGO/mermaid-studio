/// <reference lib="webworker" />
import { simd } from 'wasm-feature-detect';
import encodeWebp, { init as initWebp } from '@jsquash/webp/encode.js';
import webpEncSimdWasmUrl from '@jsquash/webp/codec/enc/webp_enc_simd.wasm?url';
import webpEncWasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url';

interface EncodeRequest {
  id: number;
  buffer: ArrayBuffer;
  width: number;
  height: number;
  quality: number;
}

interface EncodeResponse {
  id: number;
  buffer?: ArrayBuffer;
  error?: string;
}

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
      await (initWebp as unknown as (m: WebAssembly.Module) => Promise<unknown>)(module);
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.onmessage = async (evt: MessageEvent<EncodeRequest>) => {
  const { id, buffer, width, height, quality } = evt.data;
  try {
    await ensureEncoderReady();
    const pixels = new Uint8ClampedArray(buffer);
    const imageData = new ImageData(pixels, width, height);
    const clampedQuality = Math.max(1, Math.min(100, Math.round(quality || 92)));
    const webpBuffer = await encodeWebp(imageData, {
      quality: clampedQuality,
      alpha_quality: 100,
      lossless: clampedQuality >= 100 ? 1 : 0,
    });
    const out: EncodeResponse = { id, buffer: webpBuffer };
    workerScope.postMessage(out, [webpBuffer]);
  } catch (err) {
    const out: EncodeResponse = {
      id,
      error: err instanceof Error ? err.message : String(err),
    };
    workerScope.postMessage(out);
  }
};
