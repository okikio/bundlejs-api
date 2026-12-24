import * as schema from "@okikio/schema";

import { BuildRequestSchema, type BuildRequestType, type BundleQueryType } from "./contract/schemas.ts";

/** The query does not describe a build. */
export class QueryError extends Error {
  constructor(readonly issues: { path: string; message: string }[]) {
    super("The query does not describe a build");
  }
}

/**
 * Turn the query of a link into the same request that `POST /v1/builds` takes.
 *
 * The JSON schema checks the result, so both routes accept the same values and
 * use the same defaults.
 */
export async function parseBundle({ q, exports, external, minify, ...options }: BundleQueryType): Promise<BuildRequestType> {
  const names = list(q);
  if (exports && names.length > 1) throw new QueryError([{ path: "exports", message: "Use `exports` with one package. Send several packages to POST /v1/builds." }]);

  const request = {
    packages: names.map((name) => ({ name, ...exports ? { exports: list(exports) } : {} })),
    options: { ...options, ...minify ? { minify: minify === "true" } : {}, ...external ? { external: list(external) } : {} },
  };
  const checked = await schema.validate(BuildRequestSchema, request);
  if (!checked.issues) return checked.value;
  throw new QueryError(checked.issues.map(({ path = [], message }) => ({ path: path.map(String).join("."), message })));
}

const list = (text: string) => text.split(",").map((item) => item.trim()).filter(Boolean);
