import * as json from "@okikio/collection/record/json";
import { sha256 } from "@okikio/hash/digest";
import { StatusError } from "@bundle/utils/fetch-and-cache";
import { parseJSRSpec, resolveJSRVersion } from "@bundle/utils/jsr-spec";
import { resolveVersion } from "@bundle/utils/npm-search";
import { parsePackageName } from "@bundle/utils/parse-package-name";

import type { BuildRequestType } from "../contract/schemas.ts";
import type { PlanType } from "./builds.ts";

/** Part of each ID. Change it when the same plan starts to give another output. */
const REVISION = 1;

/** Longest plan that can be hashed, in bytes. Larger than the longest source, so it only guards against a mistake. */
const MAX_PLAN = 8_000_000;

/** npm registry. The old helpers use another default host. */
const REGISTRY = "https://registry.npmjs.org";

/** A registry has no version that matches. */
export class PackageError extends Error {
  constructor(readonly specifier: string) {
    super(`No version of ${specifier} matches`);
  }
}

/** A registry did not answer. The package may well exist, so the client can try again. */
export class RegistryError extends Error {
  constructor(readonly specifier: string, cause: unknown) {
    super(`The registry did not answer for ${specifier}`, { cause });
  }
}

/**
 * Turn a request into one exact build.
 *
 * Ranges and `latest` become versions first. Without that, the same ID could
 * mean another package tomorrow. Dependencies of these packages keep their own
 * ranges, so only a saved build is certain to be the same later.
 */
export async function plan(request: BuildRequestType, engine: PlanType["engine"]): Promise<PlanType> {
  // Plain objects, because a host can send a plan to another process. Schema output has no prototype, and workerd refuses to copy it.
  const options = { ...request.options, external: [...request.options.external] };
  const found = "packages" in request ? await Promise.all(request.packages.map(async ({ name, exports }) => ({ name: await pin(name), exports }))) : [];
  const source = "source" in request ? request.source : found.map(toSource).join("\n");

  const content = { revision: REVISION, source, engine, options };
  return { id: await sha256(json.stringify(content, { maximumBytes: MAX_PLAN })), source, packages: found.map(({ name }) => name), engine, options };
}

/** Write the code that exports a package. */
function toSource({ name, exports }: { name: string; exports?: readonly string[] }, index: number): string {
  const from = `from ${JSON.stringify(name)};`;
  if (exports) return `export { ${exports.join(", ")} } ${from}`;

  // `export *` leaves out the default export. When the package has none, esbuild
  // drops this line, because the entry file is TypeScript and it could be a type.
  return `export * ${from}\nexport { default${index ? ` as default${index + 1}` : ""} } ${from}`;
}

/** Replace the range in a specifier with the newest version that matches. */
async function pin(specifier: string): Promise<string> {
  if (specifier.startsWith("jsr:")) {
    const spec = parseJSRSpec(specifier);
    const version = spec && await resolveJSRVersion({ scope: spec.scope, name: spec.name, version: spec.version }).catch((error) => missing(specifier, error));
    if (!version) throw new PackageError(specifier);
    return `jsr:${spec.fullName}@${version}${spec.subpath}`;
  }

  const { name, version: range, path } = parsePackageName(specifier);
  const version = await resolveVersion(range ? `${name}@${range}` : name, REGISTRY).catch((error) => missing(specifier, error));
  if (!version) throw new PackageError(specifier);
  return `${name}@${version}${path}`;
}

/** Read a 404 as "no such package". Every other error is a problem of the registry. */
function missing(specifier: string, error: unknown): null {
  if (error instanceof StatusError && error.status === 404) return null;
  throw new RegistryError(specifier, error);
}
