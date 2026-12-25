/** Turn a request into one exact build: choose versions, check that they fit, and write the entry file. */
import type * as schema from "@okikio/schema";
import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { RegistryConfig } from "@bundle/utils/npmrc";
import type { RequestSchema } from "./create.definition.ts";
import type { OptionsType, PlanType } from "#/resources/builds.ts";
import * as json from "@okikio/collection/record/json";
import { sha256 } from "@okikio/hash/digest";
import { type PinnedType, pin } from "@bundle/utils/pin";
import { checkPeers } from "./versions.ts";
import { STRICT } from "#/resources/bundler.ts";
import { listPackages } from "./imports.ts";

export type RequestType = schema.Output<typeof RequestSchema>;

/** Part of each ID. Change it when the same request starts to give another output. */
const REVISION = 2;

/** Longest plan that can be hashed, in bytes. Larger than the longest source, so it only guards against a mistake. */
const MAX_PLAN = 8_000_000;

/** What the builds of one tenant have in common. */
export interface SpaceType {
  /** Part of each ID, so the build of a tenant never has the ID of a public one. That would say that somebody built it. */
  readonly id: string;
  /** The registries that the tenant saved. It has no tokens. A request can name others. */
  readonly registry?: RegistryConfig;
}

export async function plan(request: RequestType, engine: PlanType["engine"], cache: FetchCache, space?: SpaceType): Promise<PlanType> {
  // Plain objects, because a host can send a plan to another process, and schema output has no prototype.
  const { engine: _, external, alias, define, registries, compilers, ...rest } = request.options;
  const saved = space?.registry;
  const options = { ...saved?.registry ? { registry: saved.registry } : {}, ...rest, external: [...external], alias: { ...alias }, define: { ...define }, registries: { ...saved?.scopedRegistries, ...registries }, compilers: compilers.map((compiler) => ({ ...compiler })) } as OptionsType;
  const registry: RegistryConfig = { registry: options.registry, scopedRegistries: options.registries };
  const sources: Record<string, string> = "files" in request ? { ...request.files } as Record<string, string> : "source" in request ? { "/index.tsx": request.source } : {};
  const wanted = "packages" in request ? request.packages.map(({ name }) => name) : listPackages(sources, options);
  const pinned = await Promise.all(wanted.map((specifier) => pin(specifier, { cache, registry })));
  await checkPeers(pinned, { cache, registry });

  const { entry, files } = "packages" in request
    ? write(pinned.map((found, index) => ({ ...found, exports: request.packages[index]!.exports })))
    : { entry: "files" in request ? request.entry : "/index.tsx", files: sources };
  // The first one counts when a request names two versions of one package.
  const installed = Object.fromEntries(pinned.filter(({ registry }) => registry === "npm").map(({ name, version }) => [name, version]).reverse());

  // A file has no version, so its content can change. Ask for it again after an hour.
  const hour = pinned.some(({ registry }) => registry === "file") ? Math.floor(Date.now() / 3_600_000) : 0;

  const content = { ...space ? { space: space.id } : {}, revision: REVISION, hour, entry, files, installed, engine, options };
  const id = await sha256(json.stringify(content, { maximumBytes: MAX_PLAN }));
  return { id, entry, files, packages: pinned.map(({ specifier }) => specifier), installed, engine, options };
}

/**
 * Write the code that exports the packages.
 *
 * Named exports go through a file of plain JavaScript, where esbuild reports a name that does not exist. Whole
 * packages are in a TypeScript file, where it drops a `default` that the package does not have.
 */
function write(packages: (PinnedType & { exports?: readonly string[] })[]): Pick<PlanType, "entry" | "files"> {
  const entry: string[] = [];
  const strict: string[] = [];
  const seen = new Set<string>();

  packages.forEach(({ specifier, name, path, exports }, index) => {
    const from = JSON.stringify(specifier);
    if (exports) {
      strict.push(`export { ${exports.join(", ")} } from ${from};`);
      entry.push(`export { ${exports.join(", ")} } from "./named${STRICT}";`);
      return;
    }
    // Two versions have the same names, and `export *` drops a name that comes from two places.
    const twin = seen.has(name + path);
    seen.add(name + path);
    if (twin) entry.push(`export * as package${index + 1} from ${from};`);
    else entry.push(`export * from ${from};`, `export { default${index ? ` as default${index + 1}` : ""} } from ${from};`);
  });

  return {
    entry: "/index.ts",
    files: { "/index.ts": entry.join("\n"), ...strict.length ? { [`/named${STRICT}`]: strict.join("\n") } : {} },
  };
}
