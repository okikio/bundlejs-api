// Based on https://deno.land/x/lz4@v0.1.3/mod.ts
// Copyright 2020-present the denosaurs team. All rights reserved. MIT license.
import _init, { initSync, lz4_compress, lz4_decompress } from "./lz4.ts";

let initWASM: Uint8Array;
export const getWASM = async () => {
  if (initWASM) return initWASM;

  const { source } = await import("@bundle/compress/lz4/wasm");
  initWASM = new Uint8Array(await source());
  return initWASM;
};

let initialized: ReturnType<typeof initSync> | undefined;

/**
 * Initialize LZ4 from a precompiled module when the runtime supplies one.
 *
 * Cloudflare Workers use this path because runtime compilation from WASM bytes
 * is not allowed. Deno keeps the existing embedded-byte fallback.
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
 * Compress a byte array using lz4.
 *
 * @param input Input data.
 */
export async function compress(input: BufferSource): Promise<Uint8Array<ArrayBuffer>> {
  await init();
  return lz4_compress(input);
}

/**
 * Decompress a byte array using lz4.
 *
 * @param input Input data.
 */
export async function decompress(input: BufferSource): Promise<Uint8Array<ArrayBuffer>> {
  await init();
  return lz4_decompress(input);
}
