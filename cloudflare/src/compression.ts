import type { CompressionModules } from "../../compress/types.ts";

import { brotli } from "../../compress/node.ts";
import LZ4_WASM_MODULE from "../../compress/deno/lz4/deno_lz4_bg.wasm";
import ZSTD_WASM_MODULE from "../../compress/deno/zstd/zstd.wasm";

/**
 * How this Worker makes each type. gzip is in the runtime.
 *
 * A Worker cannot compile WASM from bytes, so Wrangler compiles these modules when it builds the Worker.
 */
export const compressionModules = {
  brotli,
  lz4: LZ4_WASM_MODULE,
  zstd: ZSTD_WASM_MODULE,
} satisfies CompressionModules;
