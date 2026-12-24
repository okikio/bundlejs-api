/** Refuse versions that npm would refuse. */
import type { PinnedType, PinOptions } from "@bundle/utils/pin";
import { getPackageOfVersion } from "@bundle/utils/npm-search";
import { getRegistryForPackage } from "@bundle/utils/npmrc";
import { ask, REGISTRY } from "@bundle/utils/pin";
import { satisfies, tryParse, tryParseRange } from "@bundle/utils/semver";

/** Packages in the request exclude each other. */
export class ConflictError extends Error {
  constructor(readonly messages: readonly string[]) {
    super(messages.join("\n"));
  }
}

/**
 * Refuse packages that cannot work together, such as React 18 with React DOM 19.
 *
 * npm stops with `ERESOLVE` for these. A bundle with two copies would build, and fail in the browser.
 */
export async function checkPeers(pinned: readonly PinnedType[], { cache, registry }: PinOptions): Promise<void> {
  const npm = pinned.filter(({ registry }) => registry === "npm");
  if (npm.length < 2) return;

  const messages = await Promise.all(npm.map(async ({ name, version, specifier }) => {
    const manifest = await ask(specifier, () => getPackageOfVersion(`${name}@${version}`, getRegistryForPackage(name, registry, REGISTRY), { cache }));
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
