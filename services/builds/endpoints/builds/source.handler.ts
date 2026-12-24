import type { Builds } from "#/resources/builds.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { FILE_CACHE, NotFound } from "./contracts.ts";
import { Show, Source } from "./source.definition.ts";

export function bind(builds: Builds) {
  return endpoint.handler(Show, async ({ input }) => {
    const job = await builds.get(input.param.id);
    if (!job) return problem.create(NotFound);
    const { entry, files } = job.plan;
    return response.create(Source, { entry, files: { ...files } }, { headers: { "cache-control": FILE_CACHE } });
  });
}
