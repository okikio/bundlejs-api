import type { Builds } from "#/resources/builds.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { NotFound } from "./contracts.ts";
import { Inspect, Status } from "./inspect.definition.ts";
import { status } from "./present.ts";

export function bind(builds: Builds) {
  return endpoint.handler(Inspect, async ({ input }) => {
    const job = await builds.get(input.param.id);
    if (!job) return problem.create(NotFound);
    // The state changes, so nobody may keep it
    return response.create(Status, status(job), { headers: { "cache-control": "no-store" } });
  });
}
