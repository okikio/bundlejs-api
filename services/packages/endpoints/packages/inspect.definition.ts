import * as endpoint from "@okikio/server/endpoint";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { PackageNotFound, RegistryUnavailable } from "@bundle/builds/endpoints/builds";
import { address, BytesSchema } from "./contracts.ts";

export const PackageSchema = schema.object({
  name: schema.string(),
  /** Exact version that the request resolved to. */
  version: schema.string(),
  /** Bytes on disk after the install, without dependencies. */
  size: BytesSchema,
  manifest: schema.unknown(),
  files: schema.array(schema.object({ path: schema.string(), bytes: BytesSchema })),
});
export const Package = response.ok(PackageSchema, { id: "package.inspect", description: "The package." });

export const Inspect = endpoint.get({
  id: "packages.inspect",
  path: "/:name/:version",
  summary: "Read a package",
  tags: ["packages"],
  param: schema.object(address),
  responses: [Package],
  problems: [PackageNotFound, RegistryUnavailable],
});
