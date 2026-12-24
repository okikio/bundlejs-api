import type * as schema from "@okikio/schema";
import type { startFor } from "./start.ts";
import * as endpoint from "@okikio/server/endpoint";
import * as problem from "@okikio/http/problem";
import { validate } from "@okikio/schema";
import { RequestSchema } from "./create.definition.ts";
import { InvalidLink, Link, type LinkSchema } from "./link.definition.ts";

/** Short, because `react` can mean a new version at any time. */
const CACHE = "public, max-age=300";

export function bind(start: ReturnType<typeof startFor>) {
  return endpoint.handler(Link, async ({ input }) => {
    const request = await read(input.query);
    if ("issues" in request) return problem.create(InvalidLink, { extensions: request });
    return await start(request, { "cache-control": CACHE });
  });
}

/** Turn the text of a link into the request that `POST` takes. The same schema checks both, so the defaults agree. */
export async function read({ q, exports, external, minify, polyfill, sourcemap, quality, ...options }: schema.Output<typeof LinkSchema>) {
  // A URL cannot have a space, so one was a `+` before the query was decoded: `.../clsx/+esm`.
  const names = list(q).map((name) => /^https?:/u.test(name) ? name.replaceAll(" ", "+") : name);
  if (exports && names.length > 1) {
    return { issues: [{ path: "exports", message: "Use `exports` with one package, or send `POST /v1/builds`." }] };
  }
  const checked = await validate(RequestSchema, {
    packages: names.map((name) => ({ name, ...exports ? { exports: list(exports) } : {} })),
    options: {
      ...options,
      ...minify ? { minify: minify === "true" } : {},
      ...quality ? { quality: Number(quality) } : {},
      ...polyfill ? { polyfill: polyfill === "true" } : {},
      ...sourcemap ? { sourcemap: sourcemap === "true" } : {},
      ...external ? { external: list(external) } : {},
    },
  });
  if (!checked.issues) return checked.value;
  return { issues: checked.issues.map(({ path = [], message }) => ({ path: path.map(String).join("."), message })) };
}

const list = (text: string) => text.split(",").map((item) => item.trim()).filter(Boolean);
