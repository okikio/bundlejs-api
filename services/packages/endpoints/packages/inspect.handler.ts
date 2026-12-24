import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import { Inspect, Package } from "./inspect.definition.ts";
import { cacheFor, reply } from "./open.ts";

export function bind(cache: FetchCache) {
  return endpoint.handler(Inspect, ({ input }) => reply(input.param, cache, (found) => {
    const files = Array.from(found.files, ([path, { length }]) => ({ path, bytes: length }));
    const manifest = found.files.get("package.json");
    return response.create(Package, {
      name: found.name,
      version: found.version,
      size: files.reduce((sum, { bytes }) => sum + bytes, 0),
      manifest: manifest ? JSON.parse(new TextDecoder().decode(manifest)) : {},
      files: files.sort((a, b) => a.path < b.path ? -1 : 1),
    }, { headers: { "cache-control": cacheFor(input.param.version, found.version) } });
  }));
}
