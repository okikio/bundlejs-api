/** Read a package from its registry, without a CDN. */
import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import { JSR_NPM_REGISTRY, parseJSRSpec, toNpmCompatName } from "@bundle/utils/jsr-spec";
import { getPackage, getPackageOfVersion } from "@bundle/utils/npm-search";
import type { PinnedType } from "@bundle/utils/pin";
import { ask, pin, REGISTRY } from "@bundle/utils/pin";
import { untar } from "@bundle/utils/untar";

/** A Worker has 128 MB for all its requests together. */
const MAX_BYTES = 64 * 1024 * 1024;

/** The package does not fit in memory. */
export class SizeError extends Error {
  constructor(readonly specifier: string) {
    super(`${specifier} is larger than ${MAX_BYTES / 1024 / 1024} MB.`);
  }
}

export interface TarballType {
  readonly name: string;
  /** Exact version that the request resolved to. */
  readonly version: string;
  /** Content by path, without the top folder of the archive. */
  readonly files: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}

/**
 * Download a package and unpack it.
 *
 * @throws {PackageError} When no version matches.
 * @throws {RegistryError} When the registry does not answer.
 * @throws {SizeError} When the package is too large.
 */
export async function open(name: string, range: string, cache: FetchCache): Promise<TarballType> {
  const { registry, version, specifier } = await pin(`${name}@${range}`, { cache });
  const { tarball, unpackedSize = 0 } = await ask(specifier, () => locate(registry, name, version, cache));
  if (unpackedSize > MAX_BYTES) throw new SizeError(specifier);

  const { response } = await ask(specifier, () => cache.request(tarball));
  const archive = await unzip(response.body!, specifier);
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  // npm ignores the name of the top folder too. It is usually `package`.
  for (const { path, content } of untar(archive)) files.set(path.slice(path.indexOf("/") + 1), content);
  return { name, version, files };
}

/** Ask the registry where the archive is. JSR has an npm registry, where `@std/bytes` is `@jsr/std__bytes`. */
async function locate(registry: PinnedType["registry"], name: string, version: string, cache: FetchCache) {
  if (registry !== "jsr") return (await getPackageOfVersion(`${name}@${version}`, REGISTRY, { cache })).dist;
  const spec = parseJSRSpec(name)!;
  const found = await getPackage(toNpmCompatName(spec.scope, spec.name), JSR_NPM_REGISTRY, { cache });
  return found.versions[version]?.dist ?? null;
}

/** Stop at the limit, because a small archive can hold gigabytes of zeros. */
async function unzip(body: ReadableStream<Uint8Array<ArrayBuffer>>, specifier: string): Promise<Uint8Array<ArrayBuffer>> {
  let size = 0;
  const limit = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new SizeError(specifier);
      controller.enqueue(chunk);
    },
  });
  return await new Response(body.pipeThrough(new DecompressionStream("gzip")).pipeThrough(limit)).bytes();
}
