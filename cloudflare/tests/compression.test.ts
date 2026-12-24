/**
 * Each type of compression in workerd, the runtime of Cloudflare Workers.
 *
 * A Worker cannot compile WASM from bytes, so a type that works in Deno can still fail there.
 */
import { equal, ok } from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { brotliCompressSync, brotliDecompressSync, constants, gunzipSync, zstdDecompressSync } from "node:zlib";
import { unstable_dev } from "wrangler";

const source = Buffer.from(Array.from({ length: 2_000 }, (_, index) => `const value${index % 97} = ${index * 31};`).join("\n"));

describe("compression in workerd", () => {
  let worker: Awaited<ReturnType<typeof unstable_dev>>;
  before(async () => {
    const config = new URL("./compression/wrangler.jsonc", import.meta.url).pathname;
    worker = await unstable_dev(new URL("./compression/worker.ts", import.meta.url).pathname, {
      config, logLevel: "error", experimental: { disableExperimentalWarning: true },
    });
  });
  after(() => worker.stop());

  async function compress(query: string): Promise<Buffer> {
    const reply = await worker.fetch(`http://worker/?${query}`, { method: "POST", body: source });
    equal(reply.status, 200);
    return Buffer.from(await reply.arrayBuffer());
  }

  for (const [type, open] of [["gzip", gunzipSync], ["brotli", brotliDecompressSync], ["zstd", zstdDecompressSync]] as const) {
    it(`${type} gives a file that others can open`, async () => ok(open(await compress(`type=${type}`)).equals(source)));
  }
  it("lz4 makes the file smaller", async () => ok((await compress("type=lz4")).length < source.length));

  it("brotli has the quality that the request names", async () => {
    const expected = brotliCompressSync(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
    equal((await compress("type=brotli&quality=11")).length, expected.length);
  });
});
