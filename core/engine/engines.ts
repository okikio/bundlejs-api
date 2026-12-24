import type { Engine } from "./engine.ts";
import { AsyncDisposableStack } from "@bundle/utils/dispose";
import { maxSatisfying, tryParse, tryParseRange } from "@bundle/utils/semver";

/** One exact engine. */
export interface EngineIdType {
  readonly name: string;
  readonly version: string;
}

/** Versions of one engine that are not ready, but that the host can open. */
export interface EngineSource {
  readonly name: string;
  /** Find the exact version for a range or a tag, such as `0.25` or `latest`. */
  find(range: string): Promise<string | undefined>;
  /** Open an exact version. {@link Engines} closes it. */
  open(version: string): Promise<Engine>;
}

export interface EngineInfoType extends EngineIdType {
  /** Versions that are ready. The first one is the default. */
  readonly versions: readonly string[];
  /** Other versions can be opened too. */
  readonly more: boolean;
}

/** The bundlers of a host, by name and version. */
export interface Engines extends AsyncDisposable {
  readonly list: readonly EngineInfoType[];
  /** Read `esbuild`, `esbuild@0.25` or `rolldown@1.5.1`. Returns nothing when this host cannot run it. */
  find(request: string): Promise<EngineIdType | undefined>;
  /** Lend an engine to `run`. It stays open until `run` ends. */
  use<Result>(id: EngineIdType, run: (engine: Engine) => Promise<Result>): Promise<Result>;
}

export interface EnginesOptions {
  readonly sources?: readonly EngineSource[];
  /** How many engines from `sources` stay open. One esbuild needs about 100 MB, so this is low. */
  readonly limit?: number;
}

interface OpenType {
  readonly engine: Promise<Engine>;
  users: number;
}

/**
 * Choose an engine for each build.
 *
 * The host owns the engines in `ready` and closes them. The first engine of each name is the default. Engines from
 * `sources` are opened by the first build that needs them, and closed here when others need the place.
 *
 * @example
 * ```ts
 * await using esbuild = new Esbuild();
 * await using engines = createEngines([esbuild, new Rolldown(rolldown, { css: esbuild })], {
 *   sources: [esbuildVersions(cache)],
 * });
 * const id = await engines.find("esbuild@0.25");
 * await engines.use(id!, (engine) => build(options, { engine, files, cache }));
 * ```
 */
export function createEngines(ready: readonly Engine[], { sources = [], limit = 2 }: EnginesOptions = {}): Engines {
  /** Engines from `sources`, the one that waits longest first. */
  const opened = new Map<string, OpenType>();
  const names = [...new Set(ready.map(({ name }) => name))];
  const versionsOf = (name: string) => ready.filter((engine) => engine.name === name).map(({ version }) => version);

  const close = async ({ engine }: OpenType) => {
    // An engine that did not open has nothing to close
    await (await engine.catch(() => undefined))?.[Symbol.asyncDispose]();
  };

  /** Close engines that nobody uses, until the limit holds. With more builds than places, it is exceeded for a while. */
  const makeRoom = async (places: number) => {
    for (const [key, entry] of opened) {
      if (opened.size <= places) return;
      if (entry.users) continue;
      opened.delete(key);
      await close(entry);
    }
  };

  return {
    list: names.map((name) => {
      const versions = versionsOf(name);
      return { name, version: versions[0]!, versions, more: sources.some((source) => source.name === name) };
    }),

    async find(request) {
      const [name = "", range] = request.split("@", 2);
      const versions = versionsOf(name);
      if (!range) return versions[0] ? { name, version: versions[0] } : undefined;

      const version = choose(versions, range) ?? await sources.find((source) => source.name === name)?.find(range);
      return version ? { name, version } : undefined;
    },

    async use({ name, version }, run) {
      const own = ready.find((engine) => engine.name === name && engine.version === version);
      if (own) return await run(own);

      const key = `${name}@${version}`;
      let entry = opened.get(key);
      if (!entry) {
        const source = sources.find((source) => source.name === name);
        if (!source) throw new Error(`This host does not run ${key}.`);
        entry = { users: 0, engine: source.open(version) };
      }
      // Last in the map means used last
      opened.delete(key);
      opened.set(key, entry);
      entry.users++;
      try {
        await makeRoom(limit);
        return await run(await entry.engine);
      } catch (error) {
        // The next build tries again. The download can have failed for a moment.
        if (await entry.engine.then(() => false, () => true) && opened.get(key) === entry) opened.delete(key);
        throw error;
      } finally {
        entry.users--;
        await makeRoom(limit);
      }
    },

    async [Symbol.asyncDispose]() {
      await using closing = new AsyncDisposableStack();
      for (const entry of opened.values()) closing.defer(() => close(entry));
      opened.clear();
    },
  };
}

/** The best of the versions that are ready. The default wins when the range accepts it. */
function choose(versions: readonly string[], range: string): string | undefined {
  if (versions.includes(range)) return range;
  const wanted = tryParseRange(range);
  if (!wanted) return;
  const parsed = versions.flatMap((version) => tryParse(version) ?? []);
  const best = maxSatisfying(parsed.slice(0, 1), wanted) ?? maxSatisfying(parsed, wanted);
  return best && versions[parsed.indexOf(best)];
}
