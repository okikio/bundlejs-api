import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from "node:zlib";
import { brotli } from "./node.ts";
import { compress } from "./mod.ts";

const bytes = new TextEncoder().encode(Array.from({ length: 2_000 }, (_, index) => `const value${index % 97} = ${index * 31};`).join("\n"));
const size = async (options: Parameters<typeof compress>[1], modules?: Parameters<typeof compress>[2]) => (await compress([bytes], options, modules)).rawCompressedSize;

describe("compress", () => {
  for (const [type, open] of [["gzip", gunzipSync], ["brotli", brotliDecompressSync], ["zstd", zstdDecompressSync]] as const) {
    it(`${type} gives a file that others can open`, async () => {
      const { content } = await compress([bytes], type);
      expect(new Uint8Array(open(content[0]!))).toEqual(bytes);
    });
  }

  it("lz4 makes the file smaller", async () => expect(await size("lz4")).toBeLessThan(bytes.length));

  it("a better quality gives a smaller file", async () => {
    expect(await size({ type: "brotli", quality: 11 })).toBeLessThan(await size({ type: "brotli", quality: 1 }));
    expect(await size({ type: "zstd", quality: 11 })).toBeLessThan(await size({ type: "zstd", quality: 1 }));
  });

  // Badges of Cloudflare and of Deno must agree
  for (const quality of [undefined, 1, 6, 11] as const) {
    it(`brotli of the runtime has the size of the WASM copy, with quality ${quality ?? "by default"}`, async () => {
      const options = { type: "brotli", ...quality ? { quality } : {} } as const;
      expect(await size(options, { brotli })).toBe(await size(options));
    });
  }
});
