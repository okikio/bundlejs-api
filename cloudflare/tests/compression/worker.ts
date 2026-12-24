import { compress, type CompressConfig } from "@bundle/compress";
import { compressionModules } from "../../src/compression.ts";

/** Compress the body in the real runtime of a Worker, with the parts that the API uses. */
export default {
  async fetch(request: Request): Promise<Response> {
    const options = Object.fromEntries(new URL(request.url).searchParams) as unknown as { type: string; quality?: string };
    const { content } = await compress(
      [new Uint8Array(await request.arrayBuffer())],
      { type: options.type, ...options.quality ? { quality: Number(options.quality) } : {} } as CompressConfig,
      compressionModules,
    );
    return new Response(content[0]);
  },
};
