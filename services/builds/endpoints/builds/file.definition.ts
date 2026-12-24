import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import * as schema from "@okikio/schema";
import { NotFound, ParametersSchema, type } from "./contracts.ts";

export const File = response.stream(schema.unknown(), {
  id: "build.file",
  description: "The file, unchanged. `Content-Type` follows its extension.",
});
export const FileNotFound = problem.define({
  id: "build.file-not-found",
  type: type("file-not-found"),
  status: 404,
  title: "File not found",
  description: "The build has no such file. `files` in the build lists them.",
});

export const Get = endpoint.get({
  id: "builds.file",
  path: "/:id/files/:path",
  summary: "Download one file: CSS, an image or a source map",
  tags: ["builds"],
  param: schema.extend(ParametersSchema, { path: schema.string({ minLength: 1, maxLength: 1_000 }) }),
  responses: [File],
  problems: [NotFound, FileNotFound],
});
