import type { Builds } from "#/resources/builds.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { FILE_CACHE, NotFound } from "./contracts.ts";
import { Download, Output } from "./output.definition.ts";

export function bind(builds: Builds) {
  return endpoint.handler(Download, async ({ input }) => {
    const output = await builds.read(input.param.id, "output");
    if (output === undefined) return problem.create(NotFound);
    return response.create(Output, output, { headers: { "cache-control": FILE_CACHE } });
  });
}
