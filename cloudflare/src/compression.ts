import type { CompressionModules } from "../../compress/types.ts";

import BROTLI_WASM_MODULE from "../../compress/deno/brotli/deno_brotli_bg.wasm";
import LZ4_WASM_MODULE from "../../compress/deno/lz4/deno_lz4_bg.wasm";
import ZSTD_WASM_MODULE from "../../compress/deno/zstd/zstd.wasm";

/**
 * Compression modules compiled by Wrangler at build time.
 *
 * Cloudflare Workers cannot compile arbitrary WASM bytes at request time.
 */
export const compressionModules = {
  brotli: BROTLI_WASM_MODULE,
  lz4: LZ4_WASM_MODULE,
  zstd: ZSTD_WASM_MODULE,
} satisfies CompressionModules;
