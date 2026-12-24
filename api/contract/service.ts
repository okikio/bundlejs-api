import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import * as endpoint from "@okikio/server/endpoint";
import * as middleware from "@okikio/server/middleware";
import * as service from "@okikio/server/service";

import { BuildsResource } from "../builds/builds.ts";
import * as problems from "./problems.ts";
import { BuildRequestSchema, BuildSchema, BundleQuerySchema, EnginesSchema, IdSchema, PendingSchema, StatusSchema } from "./schemas.ts";

/** The build is complete, and the body has its size. */
export const Built = response.ok(BuildSchema, { id: "build.done", description: "The finished build." });

/** The build needs more time. `Location` is the URL to ask, and `Retry-After` says when. */
export const Accepted = response.accepted(PendingSchema, { id: "build.running", description: "The build continues. Ask the URL in `Location` for its state." });

export const Status = response.ok(StatusSchema, { id: "build.status", description: "State of a build: `running`, `done` or `failed`." });
export const Engines = response.ok(EnginesSchema, { id: "engines.list", description: "Bundlers that a build can use." });
export const Output = response.ok(schema.string(), { id: "build.output", description: "The bundled file.", contentType: "text/javascript; charset=utf-8" });
export const OpenApi = response.ok(schema.json(), { id: "openapi.document", description: "OpenAPI description of `/v1`." });
export const Deleted = response.noContent({ id: "build.deleted", description: "The build is no longer saved." });

const Id = schema.object({ id: IdSchema });

/** Results that a new build can have. */
const building = {
  responses: [Built, Accepted],
  problems: [problems.PackageNotFound, problems.RegistryUnavailable, problems.BuildFailed],
} as const;

export const CreateBuild = endpoint.post({
  id: "builds.create",
  path: "/builds",
  summary: "Build packages or source code",
  description: "Returns a saved result when the same build exists. Equal requests at the same time share one build.",
  json: BuildRequestSchema,
  resources: [BuildsResource],
  ...building,
});

export const GetBundle = endpoint.get({
  id: "bundle.get",
  path: "/bundle",
  summary: "Build packages from a link",
  description: "Same result as `POST /v1/builds`, with the request in the URL.",
  query: BundleQuerySchema,
  resources: [BuildsResource],
  responses: building.responses,
  problems: [...building.problems, problems.InvalidBundle],
});

export const GetBuild = endpoint.get({
  id: "builds.get",
  path: "/builds/:id",
  summary: "Get the state of a build",
  param: Id,
  resources: [BuildsResource],
  responses: [Status],
  problems: [problems.BuildNotFound],
});

export const GetOutput = endpoint.get({
  id: "builds.output",
  path: "/builds/:id/output",
  summary: "Get the bundled file",
  param: Id,
  resources: [BuildsResource],
  responses: [Output],
  problems: [problems.BuildNotFound],
});

export const Admin = middleware.define({
  id: "admin",
  description: "Accept only requests with the administrator token.",
  problems: [problems.Unauthorized],
});

export const DeleteBuild = endpoint.delete({
  id: "builds.delete",
  path: "/builds/:id",
  summary: "Remove a saved build",
  param: Id,
  resources: [BuildsResource],
  middleware: [Admin],
  responses: [Deleted],
});

export const GetEngines = endpoint.get({
  id: "engines.get",
  path: "/engines",
  summary: "List the bundlers",
  responses: [Engines],
});

export const GetOpenApi = endpoint.get({
  id: "openapi.get",
  path: "/openapi.json",
  summary: "Get this document",
  responses: [OpenApi],
});

/** Faults that the client only sees as `500`. The host writes them to its log. */
export const Faults = service.observer.define({ id: "api.faults", description: "Requests that ended with an unexpected error.", events: ["failed"] });

/**
 * The bundlejs API, version 1.
 *
 * This is only a description. Importing it starts nothing, so a client, a
 * gateway or a documentation tool can use it without the rest of bundlejs.
 */
export const Api = service.define({
  id: "bundlejs.v1",
  path: "/v1",
  description: "Bundle npm and JSR packages, and measure their size.",
  endpoints: [CreateBuild, GetBundle, GetBuild, GetOutput, DeleteBuild, GetEngines, GetOpenApi],
  observers: [Faults],
});
