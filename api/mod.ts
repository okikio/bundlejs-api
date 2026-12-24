import { format } from "@std/fmt/bytes";
import { getLogger } from "@logtape/logtape";
import * as resource from "@okikio/capability/resource";
import * as json from "@okikio/collection/record/json";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import * as endpoint from "@okikio/server/endpoint";
import * as middleware from "@okikio/server/middleware";
import * as service from "@okikio/server/service";

import type { Builds, JobType, PlanType } from "./builds/builds.ts";
import type { ConfigType } from "./config.ts";
import type { BuildRequestType, BundleQueryType, StatusType } from "./contract/schemas.ts";

import { isAdmin } from "./admin.ts";
import { type BadgeType, drawBadge } from "./badge.ts";
import { BuildsResource } from "./builds/builds.ts";
import { PackageError, plan, RegistryError } from "./builds/plan.ts";
import * as contract from "./contract/mod.ts";
import { parseBundle, QueryError } from "./query.ts";

export type { Builds, JobType, PlanType } from "./builds/builds.ts";
export { Config } from "./config.ts";
export type { ConfigType } from "./config.ts";

/** Seconds that a client waits before it asks for the state of a build again. */
const RETRY_AFTER = "2";

/** Cache time for a build that a link describes. Short, because `react` can mean a new version at any time. */
const LINK_CACHE = "public, max-age=300";

/** Cache time for the file of one build. The file of an ID does not change while it is saved. */
const FILE_CACHE = "public, max-age=86400";

/** Cache time for a badge without a size, so that a README shows the size soon. */
const PENDING_CACHE = "public, max-age=10";

/** What the API borrows from its host. The host closes these. */
export interface ApiHost {
  /** Runs and saves builds. */
  readonly builds: Builds;
  /** Bundler that `builds` uses. Its version is part of each build ID. */
  readonly engine: PlanType["engine"];
  readonly config: ConfigType;
}

/** The API as a Fetch handler. Await its disposal after the last response. */
export interface Api extends AsyncDisposable {
  fetch(request: Request): Promise<Response>;
}

/**
 * Connect the `/v1` contract to a host.
 *
 * The contract checks each request and each reply, so the handlers below only
 * see valid values. They use web standards and the host, and no platform API.
 *
 * @example
 * ```ts
 * const engine = new Esbuild();
 * const builds = new MemoryBuilds((plan) => run(plan, { engine }));
 * await using api = createApi({ builds, engine, config: await Config.parse(env.ambient) });
 * Deno.serve(api.fetch);
 * ```
 */
export function createApi(host: ApiHost): Api {
  const { engine, config } = host;

  const start = async (request: BuildRequestType, builds: Builds) =>
    await builds.run(await plan(request, { name: engine.name, version: engine.version }), config.BUILD_WAIT_MS);

  async function create(request: BuildRequestType, builds: Builds, headers: Record<string, string> = {}) {
    let job: JobType;
    try {
      job = await start(request, builds);
    } catch (error) {
      if (error instanceof PackageError) return problem.create(contract.problems.PackageNotFound, { detail: error.message, extensions: { package: error.specifier } });
      if (error instanceof RegistryError) return problem.create(contract.problems.RegistryUnavailable, { detail: error.message, extensions: { package: error.specifier } });
      throw error;
    }

    const status = toStatus(job);
    if (status.state === "done") return response.create(contract.Built, status, { headers });
    if (status.state === "running") return response.create(contract.Accepted, status, { headers: { location: status.links.self, "retry-after": RETRY_AFTER } });
    return problem.create(contract.problems.BuildFailed, { extensions: { id: status.id, messages: status.messages } });
  }

  /** Say in a few words how a build ended. A problem with a package is a text here and not a reply. */
  async function describe(request: BuildRequestType, builds: Builds, size: "compressed" | "raw"): Promise<Omit<BadgeType, "label">> {
    try {
      const job = await start(request, builds);
      if (job.state === "running") return { state: "pending", value: "building" };
      if (job.state === "failed") return { state: "failed", value: "build failed" };
      const { raw, compressed, compression } = job.result.size;
      return { state: "done", value: size === "raw" ? `${format(raw)} (${job.plan.options.minify ? "minified" : "not minified"})` : `${format(compressed)} (${compression})` };
    } catch (error) {
      if (error instanceof PackageError) return { state: "failed", value: "package not found" };
      if (error instanceof RegistryError) return { state: "pending", value: "registry unavailable" };
      throw error;
    }
  }

  const implementation = service.implement(contract.Api, {
    endpoints: [
      endpoint.handler(contract.CreateBuild, async ({ input, resources }) => await create(input.json, await resources.get(BuildsResource))),

      endpoint.handler(contract.GetBundle, async ({ input, resources }) => {
        const request = await read(input.query);
        if ("issues" in request) return problem.create(contract.problems.InvalidBundle, { extensions: request });
        return await create(request, await resources.get(BuildsResource), { "cache-control": LINK_CACHE });
      }),

      endpoint.handler(contract.GetBadge, async ({ input, resources }) => {
        const { label, size, ...query } = input.query;
        const request = await read(query);
        if ("issues" in request) return problem.create(contract.problems.InvalidBundle, { extensions: request });

        const badge = await describe(request, await resources.get(BuildsResource), size);
        return response.create(contract.Badge, drawBadge({ label, ...badge }), { headers: { "cache-control": badge.state === "done" ? LINK_CACHE : PENDING_CACHE } });
      }),

      endpoint.handler(contract.GetBuild, async ({ input, resources }) => {
        const job = await (await resources.get(BuildsResource)).get(input.param.id);
        if (!job) return problem.create(contract.problems.BuildNotFound);
        return response.create(contract.Status, toStatus(job), job.state === "running" ? { headers: { "retry-after": RETRY_AFTER } } : {});
      }),

      endpoint.handler(contract.GetOutput, async ({ input, resources }) => {
        const file = await (await resources.get(BuildsResource)).output(input.param.id);
        if (file === undefined) return problem.create(contract.problems.BuildNotFound);
        return response.create(contract.Output, file, { headers: { "cache-control": FILE_CACHE } });
      }),

      endpoint.handler(contract.GetModules, async ({ input, resources }) => {
        const { id } = input.param;
        const modules = await (await resources.get(BuildsResource)).modules(id);
        if (!modules) return problem.create(contract.problems.BuildNotFound);
        return response.create(contract.Modules, { id, modules: [...modules] }, { headers: { "cache-control": FILE_CACHE } });
      }),

      endpoint.handler(contract.DeleteBuild, async ({ input, resources }) => {
        await (await resources.get(BuildsResource)).delete(input.param.id);
        return response.create(contract.Deleted, undefined);
      }),

      endpoint.handler(contract.GetEngines, () => response.create(contract.Engines, { engines: [{ name: engine.name, version: engine.version }] })),
      endpoint.handler(contract.GetOpenApi, async () => response.create(contract.OpenApi, json.copy(await document()))),
    ],
    middleware: [
      middleware.handler(contract.Admin, async ({ request }, next) =>
        await isAdmin(request, config.ADMIN_TOKEN) ? await next() : problem.create(contract.problems.Unauthorized)),
    ],
    resources: resource.implementations(resource.implement(BuildsResource, { ownership: "borrowed", create: () => host.builds })),
  });

  const logger = getLogger(["bundlejs", "api"]);
  const runtime = service.create(service.compile(implementation), {
    host: {},
    observers: [service.observer.handler(contract.Faults, (event) => logger.error("Request failed: {event}", { event }))],
  });

  return {
    fetch: async (request) => request.method === "OPTIONS" ? preflight() : share(await runtime.fetch(request)),
    [Symbol.asyncDispose]: async () => await runtime[Symbol.asyncDispose](),
  };
}

/** Describe the API as OpenAPI. It comes from the contract, so it lists exactly the routes that exist. */
export function document(): ReturnType<typeof service.openapi> {
  return service.openapi(contract.Api, { title: "bundlejs", version: "1.0.0" });
}

/** Read the query of a link. Its issues are a normal result, because the client can correct them. */
async function read(query: BundleQueryType): Promise<BuildRequestType | { issues: QueryError["issues"] }> {
  try {
    return await parseBundle(query);
  } catch (error) {
    if (error instanceof QueryError) return { issues: error.issues };
    throw error;
  }
}

function toStatus(job: JobType): StatusType {
  const { id, engine, packages } = job.plan;
  const self = `/v1/builds/${id}`;
  const about = { id, engine: { ...engine }, packages: [...packages], links: { self, output: `${self}/output`, modules: `${self}/modules` } };
  if (job.state === "running") return { ...about, state: "running" };
  if (job.state === "failed") return { ...about, state: "failed", messages: [...job.messages] };

  const { size, duration, warnings } = job.result;
  return { ...about, state: "done", size: { ...size }, duration, warnings: [...warnings] };
}

/** Let any website read the reply. The API is public and uses no cookies. */
function share(reply: Response): Response {
  const headers = new Headers(reply.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-expose-headers", "location, retry-after");
  return new Response(reply.body, { status: reply.status, statusText: reply.statusText, headers });
}

/** Browsers ask before they send JSON or a token to another site. */
function preflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, DELETE",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-max-age": "86400",
    },
  });
}
