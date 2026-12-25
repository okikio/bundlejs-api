import type { BuildConfig, ESBUILD, LocalState } from "./types.ts";
import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { FullPackageVersion, PackageJson } from "@bundle/utils/types";
import type { Disposable, AsyncDisposable } from "@bundle/utils/dispose";

import { VirtualFileSystemPlugin } from "./plugins/fs.ts";
import { RuntimePlugin } from "./plugins/runtime.ts";
import { ExternalPlugin } from "./plugins/external.ts";
import { TarballPlugin, type TarballMount } from "./plugins/tar.ts";
import { PackagePlugin, RemapPlugin } from "./plugins/package.ts";
import { ModulePlugin } from "./plugins/module.ts";
import { createLanguages } from "./plugins/language.ts";
import type { Language } from "./languages/language.ts";
import { type Compilers, createCompilers } from "./languages/compilers.ts";
import { StylePlugin } from "./plugins/style.ts";
import { AliasPlugin } from "./plugins/alias.ts";
import { HttpPlugin } from "./plugins/http.ts";
import { CdnPlugin } from "./plugins/cdn.ts";

import { Context, fromContext, toContext, withContext } from "./context/context.ts";

import { BUILD_ERROR, LOGGER_LOG, LOGGER_WARN, dispatchEvent } from "./configs/events.ts";
import { createConfig } from "./configs/config.ts";

import { DEFAULT_CDN_HOST, getCDNUrl } from "./utils/cdn-format.ts";
import { useFileSystem, type IFileSystem } from "./utils/filesystem.ts";
import type { BuildInputType, Engine, Plugin } from "./engine/engine.ts";
import { createNotice, explain } from "./engine/notice.ts";

import { bytes } from "@bundle/utils/fmt";

import { AsyncDisposableStack } from "@bundle/utils/dispose";

/**
 * Default build config
 */
export const BUILD_CONFIG: BuildConfig = {
  "entryPoints": ["/index.tsx"],
  "cdn": DEFAULT_CDN_HOST,
  "polyfill": false,

  "remapFalse": {
    "packageRemapFalse": "error",
    "importRemapFalse": "stub",
    "warnOnStubbedRemapFalse": true,
  },

  "esbuild": {
    "color": true,
    "globalName": "BundledCode",

    "logLevel": "info",
    "sourcemap": false,

    "target": ["esnext"],
    "format": "esm",
    "bundle": true,
    "minify": true,

    "treeShaking": true,
    "platform": "browser",

    "jsx": "transform"
  },

  "ansi": "ansi"
};

export interface BuildResult extends ESBUILD.BuildResult {
  outputs: ESBUILD.OutputFile[];
  contents: ESBUILD.OutputFile[];

  packageSizeArr: string[][];
  totalInstallSize: string;
  /** Unpacked bytes of each npm package in the build, by `name@version`. */
  installSizes: [string, number][];
  /** Folder in memory of each tarball, with the `name@version` that is in it. */
  mounts: Record<string, string>;
};

/**
 * Build result with Explicit Resource Management support.
 *
 * Extends `BuildResult` with `Disposable` and `AsyncDisposable` so callers
 * can use `using` / `await using` to automatically clean up per-build
 * resources (abort background SWR fetches, release registered workers, etc.)
 * when the result goes out of scope.
 *
 * Prefer `await using` over `using` — the async variant awaits all cleanup
 * (including in-flight `op_cache_put` writes), while the sync variant fires
 * cleanup without waiting.
 *
 * @example One-shot build with automatic cleanup
 * ```ts
 * {
 *   await using result = await build({ entryPoints: ["/index.tsx"] }, { engine });
 *   console.log(result.contents[0].text);
 * }
 * // ← background fetches aborted, per-build scope disposed
 * ```
 *
 * @example Manual disposal
 * ```ts
 * const result = await build({ entryPoints: ["/index.tsx"] }, { engine });
 * // … use result …
 * await result[Symbol.asyncDispose]();
 * ```
 *
 * The engine keeps running, because the host shares it between builds.
 */
export type DisposableBuildResult = BuildResult & Disposable & AsyncDisposable;

/**
 * The plugins of a build, in the order in which they answer.
 *
 * `globals` are the names that the engine must import, because the runtime does not have them.
 */
export function createPlugins(StateContext: Context<LocalState>, { engine, cache, compilers, languages: names }: Pick<BuildHost, "engine" | "cache" | "compilers" | "languages">): Pick<BuildInputType, "plugins" | "globals"> {
  const host = fromContext("host", StateContext) ?? DEFAULT_CDN_HOST;
  const { plugin: runtime, globals } = RuntimePlugin(StateContext);
  let own: Compilers | undefined;
  const languages = createLanguages(StateContext, () => own ??= compilers ?? createCompilers({ engine, cache }), names);
  const plugins: Plugin[] = [
    languages.plugin,
    ModulePlugin(StateContext, { engine, plugins: () => plugins }),
    StylePlugin(StateContext),
    AliasPlugin(StateContext),
    RemapPlugin(StateContext),
    runtime,
    ExternalPlugin(StateContext),
    TarballPlugin(StateContext),
    PackagePlugin(StateContext, languages, { defer: engine.defer ?? false }),
    VirtualFileSystemPlugin(StateContext),
    HttpPlugin(StateContext),
    CdnPlugin(withContext({ origin: host }, StateContext)),
  ];
  return { plugins, globals };
}

/** What a build borrows from its host. The host closes these, not the build. */
export interface BuildHost<E extends Engine = Engine> {
  /** Bundler that runs the build. Share one engine between builds. */
  engine: E;

  /**
   * Source files for this build, and the place where plugins put downloaded
   * files. Do not share one between builds that run at the same time, because
   * they would overwrite each other's files. Without one, the build gets a new,
   * empty file system.
   */
  files?: IFileSystem<unknown> | Promise<IFileSystem<unknown>>;

  /** Downloads. Share one between builds, so that they do not fetch a package twice. */
  cache?: FetchCache;

  /**
   * Compilers for Svelte, Sass and other languages. Share one between builds, because each one takes seconds to start.
   *
   * Without them, the build starts its own in this process.
   */
  compilers?: Compilers;

  /**
   * The languages that the build compiles. By default all.
   *
   * A file in another language goes to the engine as it is: a `.svelte` file is then text, and Sass must be valid CSS.
   */
  languages?: readonly Language[];
}

export interface BuildResultContext extends ESBUILD.BuildResult {
  state: Context<LocalState>,
  engine: Engine,
};

/**
 * Bundles entry points using esbuild-wasm with the full plugin pipeline.
 *
 * Returns a {@link DisposableBuildResult} that implements the
 * [Explicit Resource Management](https://github.com/tc39/proposal-explicit-resource-management)
 * protocol. Use `await using` to automatically abort per-build background
 * fetches and release registered resources when the result goes out of scope.
 *
 * @example
 * ```ts
 * await using result = await build({ entryPoints: ["/index.tsx"] }, { engine });
 * console.log(result.contents[0].text);
 * // ← cleanup runs automatically at end of scope
 * ```
 *
 * @example Without `using` (manual cleanup)
 * ```ts
 * const result = await build({ entryPoints: ["/index.tsx"] }, { engine });
 * console.log(result.contents[0].text);
 * await result[Symbol.asyncDispose]();
 * ```
 */
export async function build(opts: BuildConfig, { engine, files = useFileSystem(), cache, compilers, languages }: BuildHost): Promise<DisposableBuildResult> {
  // -- Per-build resource lifecycle -------------------------------------------
  // The disposable stack collects cleanup callbacks (abort controllers,
  // WASM handles, workers, …) that run in LIFO order when the build
  // finishes.
  //
  // IMPORTANT — registration order matters for LIFO disposal:
  //   1. `defer(() => abortController.abort())`                  (registered FIRST, below)
  //   2. Plugins `scope.adopt(bgPromise, awaiter)` during build  (registered mid-build)
  //
  // LIFO disposal runs #2 first (adopt awaiters drain background
  // promises, allowing in-flight `cache.put()` ops to complete
  // naturally), then #1 (abort fires as final cleanup for anything
  // still lingering).
  //
  // This prevents leaked `op_cache_put` / `fetchCancelHandle` /
  // `CacheResponseResource` handles by ensuring all async work
  // settles before the build boundary closes.
  const disposables = new AsyncDisposableStack();
  const abortController = new AbortController();

  // Register abort FIRST so it sits at the BOTTOM of the LIFO stack
  // → fires LAST on dispose (after all adopted promises settle).
  disposables.defer(async () => {
    abortController.abort();
    // Yield a microtask to let Deno clean up aborted fetch handles
    await Promise.resolve();
  });

  const StateContext = new Context<LocalState>({
    filesystem: Context.opaque(await files),
    assets: [],
    config: Context.opaque(createConfig("build", opts)),
    scope: Context.opaque(disposables),
    abort: Context.opaque(abortController),

    failedExtensionChecks: new Set(),
    failedManifestUrls: new Set(),
    host: DEFAULT_CDN_HOST,
    versions: Context.opaque(new Map()),
    ...cache ? { cache: Context.opaque(cache) } : {},

    tarballInflight: new Map(),
    tarballMounts: new Map(),
    sideEffectsMatchersCache: new Map(),

    packageManifests: new Map(),
  });

  const LocalConfig = fromContext("config", StateContext)!;
  const { origin: host } = LocalConfig?.cdn && !/:/.test(LocalConfig?.cdn) ?
    getCDNUrl(LocalConfig?.cdn + ":") :
    getCDNUrl(LocalConfig?.cdn ?? DEFAULT_CDN_HOST);

  toContext("host", host ?? DEFAULT_CDN_HOST, StateContext);

  const esbuildOpts = LocalConfig.esbuild ?? {};

  // Stores content from all external outputed files, this is for checking the gzip size when dealing with CSS and other external files
  let build_result: ESBUILD.BuildResult;

  try {
    try {
      const { plugins, globals } = createPlugins(StateContext, { engine, cache, compilers, languages });
      build_result = await engine.build({
        entryPoints: LocalConfig?.entryPoints ?? [],
        loader: {
          ".png": "file",
          ".jpeg": "file",
          ".ttf": "file",
          ".svg": "text",
          ".html": "text",
          ".scss": "css"
        },
        outdir: "/",
        plugins,
        globals,
        ...esbuildOpts,
        // After the options of the caller, which would replace the defaults as a whole. Without `NODE_ENV`,
        // packages build in development mode.
        define: {
          "__NODE__": "false",
          "process.env.NODE_ENV": "\"production\"",
          ...LocalConfig.polyfill && globals ? { "global": "globalThis" } : {},
          ...esbuildOpts.define,
        },
      });
    } catch (e) {
      throw await explain(engine, e);
    }

    const formatted = await formatBuildResult({
      state: StateContext,
      engine,
      ...build_result
    });

    // ── Attach Explicit Resource Management symbols ────────────────────
    //
    // Disposal is idempotent — `AsyncDisposableStack.disposeAsync()`
    // no-ops on subsequent calls, so it's safe if the caller invokes
    // both `[Symbol.dispose]()` and `[Symbol.asyncDispose]()`.    
    return Object.assign(formatted, {
      [Symbol.dispose]() { void disposables.disposeAsync() },
      async [Symbol.asyncDispose]() {
        await disposables.disposeAsync();
        // Yield a macrotask to let Deno runtime finalize internal resource
        // cleanup (fetchCancelHandle, CacheResponseResource) that happens
        // asynchronously after abort + promise settlement.
        await new Promise<void>(r => setTimeout(r, 0));
      },
    });
  } catch (e) {
    // Build failed — abort is already registered in the defer, but we call it
    // explicitly here for immediate cancellation of any in-flight work.
    // The subsequent disposeAsync() will no-op on the defer since abort already fired.
    abortController.abort();
    // Caller won't receive a disposable result — clean up before re-throwing.
    try { await disposables.disposeAsync(); } catch { /* don't mask the original error */ }

    const err = e as Error;
    if (!("msgs" in err)) {
      dispatchEvent(BUILD_ERROR, err);
    }

    throw e;
  }
}

export async function formatBuildResult(_ctx: BuildResultContext) {
  const LocalConfig = fromContext("config", _ctx.state)!;

  const assets = fromContext("assets", _ctx.state)! ?? [];
  const packageManifests = 
    fromContext('packageManifests', _ctx.state)
    ?? new Map<string, PackageJson | FullPackageVersion>();

  try {
    const esbuild_opts = LocalConfig.esbuild ?? {};
    let outputs: ESBUILD.OutputFile[] = [];
    let contents: ESBUILD.OutputFile[] = [];

    if (_ctx.warnings?.length > 0) {
      // Log errors with added color info. to the virtual console
      const ansiMsgs = await createNotice(_ctx.engine, _ctx.warnings, "warning", false);
      dispatchEvent(LOGGER_WARN, ansiMsgs.join("\n"));

      const message = `${ansiMsgs.length} warning(s) `;
      dispatchEvent(LOGGER_WARN, message);
    }

    // Create an array of assets and actual output files, this will later be used to calculate total file size
    outputs = await Promise.all(
      Array.from(assets ?? [])
        .concat(_ctx?.outputFiles as ESBUILD.OutputFile[])
    );

    contents = await Promise.all(
      outputs
        .map((file): ESBUILD.OutputFile | null => {
          if (/\.map$/.test(file.path))
            return null;

          // For debugging reasons, if the user chooses verbose, print all the content to the Shared Worker console
          if (esbuild_opts?.logLevel === "verbose") {
            const ignoreFile = /\.(wasm|png|jpeg|webp)$/.test(file.path);
            if (ignoreFile) {
              dispatchEvent(LOGGER_LOG, "Output File: " + file.path);
            } else {
              dispatchEvent(LOGGER_LOG, "Output File: " + file.path + "\n" + file.text);
            }
          }

          return {
            path: file.path,
            get text() { return file.text },
            get contents() { return file.contents },
            hash: file.hash
          };
        })

        // Remove null output files
        .filter(x => x !== null && x !== undefined) as ESBUILD.OutputFile[]
    );

    // Ensure a fresh filesystem on every run
    // await fs?.clear?.();
    // console.log({ contentsLen: contents.length })
    
    const packageSizeArr: [string, string][] = [];
    const installSizes: [string, number][] = [];
    let totalInstallSize = 0;

    // Collect tarball mounts for extractedSize fallback
    const tarballMounts = fromContext('tarballMounts', _ctx.state)
      ?? new Map();

    for (const [name, manifest] of packageManifests) {
      // Prefer registry-reported unpackedSize; fall back to the actual
      // bytes extracted from the tarball (pkg.pr.new packages don't have
      // dist.unpackedSize in their manifest).
      let size: number | undefined = manifest?.dist?.unpackedSize;

      if (typeof size !== "number") {
        // Search tarball mounts for a matching package
        for (const [, mount] of tarballMounts) {
          if (mount.manifest?.name === manifest?.name && mount.extractedSize > 0) {
            size = mount.extractedSize;
            break;
          }
        }
      }

      if (typeof size === "number") {
        packageSizeArr.push([name, bytes.format(size)]);
        installSizes.push([name, size]);
        totalInstallSize += size;
      }
    }

    return {
      // state: StateContext.target,
      config: LocalConfig,

      /** 
       * The output and asset files without unnecessary croft, e.g. `.map` sourcemap files 
       */
      contents,

      /**
       * The output and asset files with `.map` sourcemap files 
       */
      outputs,

      packageSizeArr,
      totalInstallSize: bytes.format(totalInstallSize),
      installSizes,
      mounts: Object.fromEntries(Array.from<TarballMount>(tarballMounts.values()).map(({ packageRoot, manifest }) => [packageRoot, `${manifest.name}@${manifest.version}`])),

      errors: _ctx.errors,
      mangleCache: _ctx.mangleCache,
      metafile: _ctx.metafile,
      outputFiles: _ctx.outputFiles,
      warnings: _ctx.warnings,
    };
  } catch (e) {
    const err = e as Error;
    if (!("msgs" in err)) {
      dispatchEvent(BUILD_ERROR, err);
    }

    throw e;
  }
}