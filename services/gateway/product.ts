/**
 * The public API: which service owns which URL.
 *
 * ```text
 *                   ┌─ /v1/builds, /v1/engines ─► builds
 * client ─► gateway ┼─ /v1/packages ────────────► packages
 *                   ├─ /v1/badge ───────────────► badges
 *                   └─ everything else ─────────► legacy
 * ```
 */
import * as badges from "@bundle/badges/endpoints/badges";
import * as builds from "@bundle/builds/endpoints/builds";
import * as engines from "@bundle/builds/endpoints/engines";
import * as bundle from "@bundle/legacy/endpoints/bundle";
import * as cache from "@bundle/legacy/endpoints/cache";
import * as site from "@bundle/legacy/endpoints/site";
import * as packages from "@bundle/packages/endpoints/packages";
import * as gateway from "@okikio/server/gateway";
import * as http from "@okikio/server/http";
import { leafEndpoints } from "@okikio/server/service";
import { describe } from "./openapi.ts";

const mounts = [builds.Mount, engines.Mount, packages.Mount, badges.Mount, bundle.Mount, cache.Mount, site.Mount];

/** Without this the gateway sends `no-store`, and each view of a README would draw its badges again. */
const CachePolicy = gateway.policy({
  id: "service-cache-time",
  endpoints: mounts.flatMap((mount) => leafEndpoints(mount.target.endpoints)),
  cache: gateway.passThroughCache(),
});

export const ProductDefinition = gateway.define({
  id: "bundlejs",
  description: "Bundle npm and JSR packages, and see what they cost.",
  services: mounts,
  policies: [CachePolicy, builds.Policy, cache.TokenPolicy],
});

/** Answers the requests of one service. */
export type FetchType = (request: Request) => Response | Promise<Response>;

/** Where each service runs is the choice of the host: in this process, or behind a binding to another Worker. */
export interface ServicesType {
  readonly builds: FetchType;
  readonly packages: FetchType;
  readonly badges: FetchType;
  readonly legacy: FetchType;
}

/** The old API built something on every path. These folders are the exception: an unknown URL there is `404`. */
const Strict = /^\/(v\d+|\.well-known)(\/|$)/u;

/** `cors()` answers only a request with an `Origin`. A shared cache can keep a reply to one without it, so say it always. */
const everyone: http.Middleware = async (request, next) =>
  http.withHeaders(await next(request), { "Access-Control-Allow-Origin": "*" });

/** Connect the services. It opens nothing and owns nothing, so there is nothing to close. */
export function create(services: ServicesType): http.App {
  const compiled = gateway.compile(ProductDefinition);
  const upstreams = new Map([
    [originOf(builds.Mount), services.builds],
    [originOf(packages.Mount), services.packages],
    [originOf(badges.Mount), services.badges],
    [originOf(bundle.Mount), services.legacy],
  ]);
  const runtime = gateway.create(compiled, {
    async fetch(input, init) {
      const request = new Request(input, init);
      const { origin } = new URL(request.url);
      const upstream = upstreams.get(origin);
      if (!upstream) throw new TypeError(`No service answers ${origin}.`);
      return await upstream(request);
    },
  });

  // Made for the first reader, then kept: the definitions cannot change while the process runs.
  let document: ReturnType<typeof describe> | undefined;

  return http.create({
    middleware: [everyone, http.cors()],
    routes: [
      http.route("GET", "/openapi.json", async () => Response.json(await (document ??= describe(compiled)))),
      http.route("GET", "/health", http.health()),
    ],
    notFound(request) {
      const url = new URL(request.url);
      if (gateway.match(compiled, request) || Strict.test(url.pathname)) return runtime.fetch(request);
      // `/anything?q=react` has always been the same as `/?q=react`
      url.pathname = "/";
      return runtime.fetch(new Request(url, request));
    },
  });
}

function originOf(mount: gateway.GatewayMount): string {
  return new URL(mount.origin).origin;
}
