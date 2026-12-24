/** Choose exact versions, with the rules of npm. */
import type { FetchCache } from "./fetch-and-cache.ts";
import { StatusError } from "./fetch-and-cache.ts";
import { parseJSRSpec, resolveJSRVersion } from "./jsr-spec.ts";
import { resolveVersion } from "./npm-search.ts";
import { parsePackageName } from "./parse-package-name.ts";

export const REGISTRY = "https://registry.npmjs.org";

/** No version matches, or the package does not exist. */
export class PackageError extends Error {
  constructor(readonly specifier: string) {
    super(`No version of ${specifier} matches.`);
  }
}

/** A registry did not answer. The package can exist, so the client can try again. */
export class RegistryError extends Error {
  constructor(readonly specifier: string, cause: unknown) {
    super(`The registry did not answer for ${specifier}.`, { cause });
  }
}

export interface PinnedType {
  readonly registry: "npm" | "jsr";
  readonly name: string;
  readonly version: string;
  /** Path in the package with a slash in front, or empty. */
  readonly path: string;
  /** The import for this exact version. */
  readonly specifier: string;
}

/** Replace the range or tag in a specifier with the version that npm installs for it. */
export async function pin(specifier: string, cache: FetchCache): Promise<PinnedType> {
  if (specifier.startsWith("jsr:")) {
    const spec = parseJSRSpec(specifier);
    if (!spec) throw new PackageError(specifier);
    const version = await ask(specifier, () => resolveJSRVersion(spec, { cache }));
    const name = spec.fullName;
    return { registry: "jsr", name, version, path: spec.subpath, specifier: `jsr:${name}@${version}${spec.subpath}` };
  }

  const { name, version: range, path } = parsePackageName(specifier);
  const version = await ask(specifier, () => resolveVersion(`${name}@${range || "latest"}`, REGISTRY, { cache }));
  return { registry: "npm", name, version, path, specifier: `${name}@${version}${path}` };
}

/** Read a `404` or no result as "no such package". Every other error is a problem of the registry. */
export async function ask<Value>(specifier: string, request: () => Promise<Value | null>): Promise<Value> {
  try {
    const found = await request();
    if (found !== null) return found;
  } catch (error) {
    if (!(error instanceof StatusError && error.status === 404)) throw new RegistryError(specifier, error);
  }
  throw new PackageError(specifier);
}
