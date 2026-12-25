import type { Tools } from "#/resources/bundler.ts";
import type { Builds, JobType } from "#/resources/builds.ts";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { Build, Conflict, EngineUnavailable, Failed, PackageNotFound, RegistryUnavailable, Running } from "./contracts.ts";
import { plan, type RequestType, type SpaceType } from "./plan.ts";
import { status } from "./present.ts";
import { PackageError, RegistryError } from "@bundle/utils/pin";
import { ConflictError } from "./versions.ts";

/** What this service borrows from its host. The host closes these. */
export interface Host extends Pick<Tools, "engines" | "cache"> {
  readonly builds: Builds;
  /** How long a request waits for its build before it gets a progress URL, in milliseconds. */
  readonly wait: number;
  /** Absent for the public builds. */
  readonly space?: SpaceType;
}

/** Seconds that a client waits before it asks for the state of a build again. */
const RETRY_AFTER = "2";

/** Run a request, for `POST` and for a link. Both give the same reply. */
export function startFor({ builds, engines, cache, wait, space }: Host) {
  return async (request: RequestType, headers: Record<string, string> = {}) => {
    let job: JobType;
    try {
      const engine = await engines.find(request.options.engine);
      if (!engine) return problem.create(EngineUnavailable);
      job = await builds.run(await plan(request, engine, cache, space), wait);
    } catch (error) {
      return refuse(error);
    }

    const value = status(job);
    if (value.state === "done") return response.create(Build, value, { headers });
    if (value.state === "running") {
      return response.create(Running, value, { headers: { location: value.links.self, "retry-after": RETRY_AFTER } });
    }
    return problem.create(Failed, { extensions: { id: value.id, messages: value.messages } });
  };
}

/** Name the problem that a client can act on. Any other error is a fault, and stays one. */
function refuse(error: unknown) {
  if (error instanceof PackageError) {
    return problem.create(PackageNotFound, { detail: error.message, extensions: { package: error.specifier } });
  }
  if (error instanceof RegistryError) {
    return problem.create(RegistryUnavailable, { detail: error.message, extensions: { package: error.specifier } });
  }
  if (error instanceof ConflictError) {
    return problem.create(Conflict, { detail: error.message, extensions: { messages: [...error.messages] } });
  }
  throw error;
}
