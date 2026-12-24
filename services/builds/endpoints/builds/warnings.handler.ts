import type { Builds } from "#/resources/builds.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { FILE_CACHE, NotFound } from "./contracts.ts";
import { Warn, Warnings } from "./warnings.definition.ts";

export function bind(builds: Builds) {
  return endpoint.handler(Warn, async ({ input }) => {
    const warnings = await builds.read(input.param.id, "warnings");
    if (warnings === undefined) return problem.create(NotFound);
    return response.create(Warnings, { warnings: [...warnings] }, { headers: { "cache-control": FILE_CACHE } });
  });
}
