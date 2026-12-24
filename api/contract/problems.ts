import * as problem from "@okikio/http/problem";
import * as schema from "@okikio/schema";

import { IdSchema } from "./schemas.ts";

/** Clients compare this URL, so it stays the same when the title or the text changes. */
const type = problem.namespace("https://bundlejs.com/problems/");

export const BuildNotFound = problem.define({
  id: "build.not-found",
  type: type("build-not-found"),
  status: 404,
  title: "Build not found",
  description: "No saved build has this ID. Builds expire, so send the request again to get it back.",
});

export const PackageNotFound = problem.define({
  id: "package.not-found",
  type: type("package-not-found"),
  status: 404,
  title: "Package not found",
  description: "The registry has no version of a package that matches the request.",
  extensions: { schema: schema.object({ package: schema.string() }) },
});

export const RegistryUnavailable = problem.define({
  id: "registry.unavailable",
  type: type("registry-unavailable"),
  status: 502,
  title: "Registry unavailable",
  description: "A package registry did not answer. The package may exist, so try again.",
  extensions: { schema: schema.object({ package: schema.string() }) },
});

export const BuildFailed = problem.define({
  id: "build.failed",
  type: type("build-failed"),
  status: 422,
  title: "Build failed",
  description: "The source or a package has an error, so the same request fails again.",
  extensions: { schema: schema.object({ id: IdSchema, messages: schema.array(schema.string()) }) },
});

export const InvalidBundle = problem.define({
  id: "bundle.invalid",
  type: type("invalid-bundle"),
  status: 400,
  title: "Invalid bundle query",
  description: "The query is valid text, but does not describe a build.",
  extensions: { schema: schema.object({ issues: schema.array(schema.object({ path: schema.string(), message: schema.string() })) }) },
});

export const Unauthorized = problem.define({
  id: "admin.unauthorized",
  type: type("unauthorized"),
  status: 401,
  title: "Unauthorized",
  description: "The request needs the administrator token as `Authorization: Bearer <token>`.",
});
