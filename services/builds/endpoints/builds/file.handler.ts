import type { Builds } from "#/resources/builds.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as response from "@okikio/http/response";
import { contentType } from "@bundle/utils/media-types";
import { FILE_CACHE, NotFound } from "./contracts.ts";
import { File, FileNotFound, Get } from "./file.definition.ts";

export function bind(builds: Builds) {
  return endpoint.handler(Get, async ({ input }) => {
    const { id, path } = input.param;
    const files = await builds.read(id, "files");
    if (!files) return problem.create(NotFound);

    const content = Object.hasOwn(files, path) ? files[path] : undefined;
    if (!content) return problem.create(FileNotFound);
    const extension = /\.\w+$/u.exec(path)?.[0] ?? "";
    return response.create(File, new Response(content).body, {
      headers: {
        "content-type": contentType(extension) ?? "application/octet-stream",
        "cache-control": FILE_CACHE,
        // An SVG or HTML file of a package must not run as a page of this API.
        "content-security-policy": "sandbox",
        "x-content-type-options": "nosniff",
      },
    });
  });
}
