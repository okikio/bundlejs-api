/**
 * Brotli from the runtime, for hosts with `node:zlib`: Cloudflare Workers, Node, Deno and Bun.
 *
 * It is the same Google code as our WASM copy and gives the same size, but a Worker does not have to carry 1.5 MB for
 * it. zstd stays on WASM everywhere, because each runtime has another version of it, and their sizes differ.
 */
import type { CompressType } from "./types.ts";
import { brotliCompress, constants } from "node:zlib";

/** Quality 6 is the default of our WASM copy too. */
export const brotli: CompressType = (bytes, quality = 6) =>
  new Promise((resolve, reject) => {
    const params = { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_LGWIN]: 22 };
    brotliCompress(bytes, { params }, (error, result) => {
      if (error) reject(error);
      else resolve(new Uint8Array(result.buffer as ArrayBuffer, result.byteOffset, result.byteLength));
    });
  });
