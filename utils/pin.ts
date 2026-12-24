/** Choose exact versions, with the rules of npm. */
import type { FetchCache } from "./fetch-and-cache.ts";
import type { RegistryConfig } from "./npmrc.ts";
import { StatusError } from "./fetch-and-cache.ts";
import { parseJSRSpec, resolveJSRVersion } from "./jsr-spec.ts";
import { resolveVersion } from "./npm-search.ts";
import { getRegistryForPackage } from "./npmrc.ts";
import { parsePackageName } from "./parse-package-name.ts";

export const REGISTRY = "https://registry.npmjs.org";

/** Prefixes for a place that has npm packages, each in the version that we ask for. */
const NPM = /^(?<source>unpkg|esm|esm\.sh|jsdelivr|esm\.run|npm|npm\.registry):(?!\/)/u;

/** Prefixes and URLs for one file. Skypack is here, because it sends the version that it wants. */
const FILE = /^(?:https?:|github:|jsdelivr\.gh:|deno:|skypack:)/u;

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
  /** `file` is a URL or a repository. It has no version, so its content can change. */
  readonly registry: "npm" | "jsr" | "file";
  /** Name of the package. For a file, the whole specifier. */
  readonly name: string;
  /** Empty for a file. */
  readonly version: string;
  /** Path in the package with a slash in front, or empty. */
  readonly path: string;
  /** The import for this exact version. */
  readonly specifier: string;
}

export interface PinOptions {
  readonly cache: FetchCache;
  /** Where to find npm packages. The public registry, when absent. */
  readonly registry?: RegistryConfig;
}

/** Replace the range or tag in a specifier with the version that npm installs for it. */
export async function pin(specifier: string, { cache, registry }: PinOptions): Promise<PinnedType> {
  if (FILE.test(specifier)) return { registry: "file", name: specifier, version: "", path: "", specifier };

  if (/^jsr(\.registry)?:/u.test(specifier)) {
    const spec = parseJSRSpec(specifier.replace(/^jsr\.registry:/u, "jsr:"));
    if (!spec) throw new PackageError(specifier);
    const version = await ask(specifier, () => resolveJSRVersion(spec, { cache }));
    const name = spec.fullName;
    return { registry: "jsr", name, version, path: spec.subpath, specifier: `jsr:${name}@${version}${spec.subpath}` };
  }

  const prefix = NPM.exec(specifier)?.[0] ?? "";
  const { name, version: range, path } = parsePackageName(specifier.slice(prefix.length));
  const host = getRegistryForPackage(name, registry, REGISTRY);
  const version = await ask(specifier, () => resolveVersion(`${name}@${range || "latest"}`, host, { cache }));
  return { registry: "npm", name, version, path, specifier: `${prefix}${name}@${version}${path}` };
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
