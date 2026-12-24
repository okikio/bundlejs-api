import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { PackageNotFound, RegistryUnavailable, type } from "@bundle/builds/endpoints/builds";
import { address } from "./contracts.ts";

export const File = response.stream(schema.unknown(), {
  id: "package.file",
  description: "The file, unchanged. `Content-Type` follows its extension.",
});
export const FileNotFound = problem.define({
  id: "package.file-not-found",
  type: type("file-not-found"),
  status: 404,
  title: "File not found",
  description: "This version of the package has no such file.",
});

export const Download = endpoint.get({
  id: "packages.file",
  path: "/:name/:version/files/:path",
  summary: "Download one file",
  tags: ["packages"],
  param: schema.object({ ...address, path: schema.string({ minLength: 1, maxLength: 1_000 }) }),
  responses: [File],
  problems: [PackageNotFound, FileNotFound, RegistryUnavailable],
});
