import type { Builds } from "#/resources/builds.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { FILE_CACHE, NotFound } from "./contracts.ts";
import { Analyze, Analysis } from "./analysis.definition.ts";

export function bind(builds: Builds) {
  return endpoint.handler(Analyze, async ({ input }) => {
    const analysis = await builds.read(input.param.id, "analysis");
    if (analysis === undefined) return problem.create(NotFound);
    return response.create(Analysis, analysis, { headers: { "cache-control": FILE_CACHE } });
  });
}
