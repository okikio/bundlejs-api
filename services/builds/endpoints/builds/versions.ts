/** Choose exact versions, with the rules of npm. */
import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import { StatusError } from "@bundle/utils/fetch-and-cache";
import { parseJSRSpec, resolveJSRVersion } from "@bundle/utils/jsr-spec";
import { getPackageOfVersion, resolveVersion } from "@bundle/utils/npm-search";
import { parsePackageName } from "@bundle/utils/parse-package-name";
import { satisfies, tryParse, tryParseRange } from "@bundle/utils/semver";

const REGISTRY = "https://registry.npmjs.org";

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

/** Packages in the request exclude each other. */
export class ConflictError extends Error {
  constructor(readonly messages: readonly string[]) {
    super(messages.join("\n"));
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

/**
 * Refuse packages that cannot work together, such as React 18 with React DOM 19.
 *
 * npm stops with `ERESOLVE` for these. A bundle with two copies would build, and fail in the browser.
 */
export async function checkPeers(pinned: readonly PinnedType[], cache: FetchCache): Promise<void> {
  const npm = pinned.filter(({ registry }) => registry === "npm");
  if (npm.length < 2) return;

  const messages = await Promise.all(npm.map(async ({ name, version, specifier }) => {
    const manifest = await ask(specifier, () => getPackageOfVersion(`${name}@${version}`, REGISTRY, { cache }));
    return Object.entries(manifest.peerDependencies ?? {}).flatMap(([peer, range]) => {
      const copies = npm.filter((other) => other.name === peer);
      if (!copies.length || copies.some((copy) => accepts(range, copy.version))) return [];
      return [`${name}@${version} needs ${peer}@${range}, but the request has ${peer}@${copies[0]!.version}.`];
    });
  }));
  const found = [...new Set(messages.flat())];
  if (found.length) throw new ConflictError(found);
}

/** A range that is not semver, such as a tag or a URL, cannot be checked here, so it is accepted. */
function accepts(range: string, version: string): boolean {
  const parsedRange = tryParseRange(range);
  const parsed = tryParse(version);
  return !parsedRange || !parsed || satisfies(parsed, parsedRange);
}

/** Read a `404` or no result as "no such package". Every other error is a problem of the registry. */
async function ask<Value>(specifier: string, request: () => Promise<Value | null>): Promise<Value> {
  try {
    const found = await request();
    if (found !== null) return found;
  } catch (error) {
    if (!(error instanceof StatusError && error.status === 404)) throw new RegistryError(specifier, error);
  }
  throw new PackageError(specifier);
}
