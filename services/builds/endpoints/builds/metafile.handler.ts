import type { Builds } from "#/resources/builds.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { FILE_CACHE, NotFound } from "./contracts.ts";
import { Describe, Metafile } from "./metafile.definition.ts";

export function bind(builds: Builds) {
  return endpoint.handler(Describe, async ({ input }) => {
    const metafile = await builds.read(input.param.id, "metafile");
    if (metafile === undefined) return problem.create(NotFound);
    return response.create(Metafile, metafile, { headers: { "cache-control": FILE_CACHE } });
  });
}
