import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import * as schema from "@okikio/schema";
import { started, type } from "./contracts.ts";
import { EngineNameSchema } from "./create.definition.ts";

/** A build as text, for links and badges. Lists use commas. */
export const link = {
  /** Packages, such as `react,react-dom@19/client`, or URLs. Write a comma in a URL as `%2C`, encoded once more. */
  q: schema.string({ minLength: 1, maxLength: 2_000 }),
  /** Exports to keep. Only valid with one package. */
  exports: schema.optional(schema.string({ minLength: 1, maxLength: 4_000 })),
  engine: schema.optional(EngineNameSchema),
  format: schema.optional(schema.oneOf(["esm", "cjs", "iife"])),
  platform: schema.optional(schema.oneOf(["browser", "node", "neutral"])),
  minify: schema.optional(schema.oneOf(["true", "false"])),
  target: schema.optional(schema.string({ maxLength: 40 })),
  external: schema.optional(schema.string({ maxLength: 4_000 })),
  cdn: schema.optional(schema.string({ maxLength: 2_000 })),
  registry: schema.optional(schema.string({ maxLength: 2_000 })),
  polyfill: schema.optional(schema.oneOf(["true", "false"])),
  jsx: schema.optional(schema.oneOf(["transform", "automatic", "preserve"])),
  sourcemap: schema.optional(schema.oneOf(["true", "false"])),
  compression: schema.optional(schema.oneOf(["gzip", "brotli", "zstd", "lz4"])),
  quality: schema.optional(schema.string({ pattern: /^([1-9]|1[01])$/u })),
};
export const LinkSchema = schema.object(link);

/** Each value is valid text, but together they do not describe a build. */
export const InvalidLink = problem.define({
  id: "link.invalid",
  type: type("invalid-link"),
  status: 400,
  title: "Invalid link",
  description: "The query does not describe a build. `issues` says which value is wrong.",
  extensions: {
    schema: schema.object({ issues: schema.array(schema.object({ path: schema.string(), message: schema.string() })) }),
  },
});

export const Link = endpoint.get({
  id: "builds.link",
  path: "/",
  summary: "Build packages from a link",
  tags: ["builds"],
  query: LinkSchema,
  responses: started.responses,
  problems: [...started.problems, InvalidLink],
});
