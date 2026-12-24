// https://deno.land/x/brotli@v0.1.7/mod.ts
// Copyright 2020-present the denosaurs team. All rights reserved. MIT license.
import _init, { compress as wasm_compress, decompress as wasm_decompress, initSync } from "./brotli.ts";

let initWASM: Uint8Array;
export const getWASM = async () => {
  if (initWASM) return initWASM;

  const { source } = await import("@bundle/compress/brotli/wasm");
  initWASM = new Uint8Array(await source());
  return (initWASM);
};

/** Brotli exports initialized once from either a compiled module or the portable byte source. */
let initialized: ReturnType<typeof initSync> | undefined;

/**
 * Initialize Brotli without forcing every runtime to compile WASM from bytes.
 *
 * Pass a precompiled `deno_brotli_bg.wasm` module in runtimes such as Cloudflare
 * Workers. Omit it in Deno and other runtimes that can keep the embedded-byte path.
 */
export const init = async (wasmModule?: WebAssembly.Module) => {
  if (initialized) return initialized;

  if (wasmModule) {
    initialized = initSync(wasmModule);
    return initialized;
  }

  const bytes = await getWASM();
  initialized = await _init(bytes) as ReturnType<typeof initSync>;
  return initialized;
};

/**
 * Compress a byte array.
 *
 * ```typescript
 * import { compress } from "https://deno.land/x/brotli/mod.ts";
 * const text = new TextEncoder().encode("X".repeat(64));
 * console.log(text.length);                   // 64 Bytes
 * console.log(compress(text).length);         // 10 Bytes
 * ```
 *
 * @param input Input data.
 * @param bufferSize Read buffer size
 * @param quality Controls the compression-speed vs compression-
 * density tradeoff. The higher the quality, the slower the compression.
 * @param lgwin Base 2 logarithm of the sliding window size.
 */
export async function compress(
  input: BufferSource,
  bufferSize = 4096,
  quality = 6,
  lgwin = 22,
): Promise<Uint8Array<ArrayBuffer>> {
  await init();
  return wasm_compress(input, bufferSize, quality, lgwin);
}

/**
 * Decompress a byte array.
 *
 * ```typescript
 * import { decompress } from "https://deno.land/x/brotli/mod.ts.ts";
 * const compressed = Uint8Array.from([ 27, 63, 0, 0, 36, 176, 226, 153, 64, 18 ]);
 * console.log(compressed.length);             // 10 Bytes
 * console.log(decompress(compressed).length); // 64 Bytes
 * ```
 *
 * @param input Input data.
 * @param bufferSize Read buffer size
 */
export async function decompress(
  input: BufferSource,
  bufferSize = 4096,
): Promise<Uint8Array<ArrayBuffer>> {
  await init();
  return wasm_decompress(input, bufferSize);
}