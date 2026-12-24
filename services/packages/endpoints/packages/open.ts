import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import * as problem from "@okikio/http/problem";
import { PackageNotFound, RegistryUnavailable } from "@bundle/builds/endpoints/builds";
import { PackageError, RegistryError } from "@bundle/utils/pin";
import { open, SizeError, type TarballType } from "#/resources/tarball.ts";
import { PackageTooLarge } from "./contracts.ts";

/** What this service borrows from its host. */
export interface Host {
  readonly cache: FetchCache;
}

/** An exact version never changes. A range or a tag can mean a new version at any time. */
export const cacheFor = (asked: string, found: string) => `public, max-age=${asked === found ? 86_400 : 300}`;

/** Open a package and answer with it, or name the problem that a client can act on. */
export async function reply<Reply>(
  { name, version }: { readonly name: string; readonly version: string },
  cache: FetchCache,
  answer: (found: TarballType) => Reply,
) {
  let found: TarballType;
  try {
    found = await open(name, version, cache);
  } catch (error) {
    return refuse(error);
  }
  return answer(found);
}

/** Any error without a problem is a fault, and stays one. */
function refuse(error: unknown) {
  if (error instanceof PackageError) {
    return problem.create(PackageNotFound, { detail: error.message, extensions: { package: error.specifier } });
  }
  if (error instanceof SizeError) {
    return problem.create(PackageTooLarge, { detail: error.message, extensions: { package: error.specifier } });
  }
  if (error instanceof RegistryError) {
    return problem.create(RegistryUnavailable, { detail: error.message, extensions: { package: error.specifier } });
  }
  throw error;
}
