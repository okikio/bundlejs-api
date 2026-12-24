import type { ESBUILD } from "../types.ts";
import type { BuildInputType, Plugin, PluginBuild } from "./engine.ts";

/** A module, and what its plugin said about it. Lives as long as one build. */
export interface ModuleType {
  readonly path: string;
  readonly namespace: string;
  readonly suffix: string;
  /** Value that the plugin passes from one hook to the next, such as the manifest of the package. */
  pluginData: unknown;
  /** Folder that relative imports in this module start from. Known after the module is loaded. */
  resolveDir: string;
}

/** Namespace of modules that no plugin claimed. */
export const FILE_NAMESPACE = "file";

type Hook<Handler> = ESBUILD.OnLoadOptions & { handler: Handler };
type ResolveHook = Hook<(args: ESBUILD.OnResolveArgs) => ESBUILD.OnResolveResult | null | undefined | Promise<ESBUILD.OnResolveResult | null | undefined>>;
type LoadHook = Hook<(args: ESBUILD.OnLoadArgs) => ESBUILD.OnLoadResult | null | undefined | Promise<ESBUILD.OnLoadResult | null | undefined>>;

/**
 * Runs plugins by esbuild's rule: ask each one in order, and use the first result.
 *
 * esbuild has this rule inside. Engines that have other hooks use this class, so
 * a package resolves in the same way on each of them. Create one for each build,
 * because plugins keep state in their `setup` call.
 */
export class Chain {
  readonly warnings: ESBUILD.PartialMessage[] = [];
  readonly #resolvers: ResolveHook[] = [];
  readonly #loaders: LoadHook[] = [];

  private constructor() {}

  /** Set up the plugins. */
  static async open(plugins: readonly Plugin[], options: BuildInputType): Promise<Chain> {
    const chain = new Chain();
    const build: PluginBuild = {
      initialOptions: options,
      onResolve: (match, handler) => void chain.#resolvers.push({ ...match, handler }),
      onLoad: (match, handler) => void chain.#loaders.push({ ...match, handler }),
      resolve: (path, args) => chain.resolve(path, args),
    };
    for (const plugin of plugins) await plugin.setup(build);
    return chain;
  }

  /** Find the module that an import refers to. A path that no plugin knows returns `errors`. */
  async resolve(path: string, args: Partial<ESBUILD.ResolveOptions> = {}): Promise<ESBUILD.ResolveResult> {
    const { importer = "", namespace = FILE_NAMESPACE, resolveDir = "", kind = "import-statement", pluginData } = args;
    for (const hook of this.#resolvers) {
      if (!matches(hook, namespace, path)) continue;
      const found = await hook.handler({ path, importer, namespace, resolveDir, kind, pluginData, with: args.with ?? {} });
      if (!found) continue;

      this.warnings.push(...found.warnings ?? []);
      // Without a path the plugin only watched, as in esbuild, and the next one decides.
      if (!found.path && !found.external && !found.errors?.length) continue;
      return {
        errors: (found.errors ?? []) as ESBUILD.Message[],
        warnings: [],
        path: found.path ?? path,
        external: found.external ?? false,
        sideEffects: found.sideEffects ?? true,
        namespace: found.namespace ?? FILE_NAMESPACE,
        suffix: found.suffix ?? "",
        pluginData: found.pluginData,
      };
    }

    const errors = [{ text: `Could not resolve "${path}"` }] as ESBUILD.Message[];
    return { errors, warnings: [], path: "", external: false, sideEffects: true, namespace: "", suffix: "", pluginData: undefined };
  }

  /** Get the source of a module, and save what its imports need to resolve. */
  async load(module: ModuleType): Promise<ESBUILD.OnLoadResult | undefined> {
    const { path, namespace, suffix, pluginData } = module;
    for (const hook of this.#loaders) {
      if (!matches(hook, namespace, path)) continue;
      const loaded = await hook.handler({ path, namespace, suffix, pluginData, with: {} });
      if (!loaded) continue;

      this.warnings.push(...loaded.warnings ?? []);
      module.resolveDir = loaded.resolveDir ?? "";
      module.pluginData = loaded.pluginData;
      return loaded;
    }
  }
}

function matches(hook: ESBUILD.OnLoadOptions, namespace: string, path: string): boolean {
  return (!hook.namespace || hook.namespace === namespace) && hook.filter.test(path);
}
