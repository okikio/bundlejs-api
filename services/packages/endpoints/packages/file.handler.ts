import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { contentType } from "@bundle/utils/media-types";
import { Download, File, FileNotFound } from "./file.definition.ts";
import { cacheFor, reply } from "./open.ts";

export function bind(cache: FetchCache) {
  return endpoint.handler(Download, ({ input }) => reply(input.param, cache, (found) => {
    const { path, version } = input.param;
    const content = found.files.get(path);
    if (!content) return problem.create(FileNotFound);
    return response.create(File, new Response(content).body, {
      headers: {
        "content-type": typeOf(path, content),
        "cache-control": cacheFor(version, found.version),
        // Anyone can publish an HTML or SVG file. Its scripts must not run as a page of this API.
        "content-security-policy": "sandbox",
        "x-content-type-options": "nosniff",
      },
    });
  }));
}

/** The media type list says that `.ts` is a video, and knows nothing about `LICENSE`. */
function typeOf(path: string, content: Uint8Array): string {
  const extension = /\.\w+$/u.exec(path)?.[0] ?? "";
  if (!/^\.([cm]?ts|[jt]sx)$/u.test(extension)) {
    const known = extension && contentType(extension);
    if (known) return known;
    if (content.subarray(0, 1024).includes(0)) return "application/octet-stream";
  }
  return "text/plain; charset=UTF-8";
}
