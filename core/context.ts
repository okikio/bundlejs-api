import type { BuildConfig, ESBUILD, LocalState } from "./types.ts";
import type { Disposable, AsyncDisposable } from "@bundle/utils/dispose";
import type { BuildHost, DisposableBuildResult } from "./build.ts";
import type { Esbuild } from "./engine/esbuild/esbuild.ts";

import { VirtualFileSystemPlugin } from "./plugins/fs.ts";
import { ExternalPlugin } from "./plugins/external.ts";
import { TarballPlugin } from "./plugins/tar.ts";
import { PackagePlugin } from "./plugins/package.ts";
import { AliasPlugin } from "./plugins/alias.ts";
import { HttpPlugin } from "./plugins/http.ts";
import { CdnPlugin } from "./plugins/cdn.ts";

import { createConfig } from "./configs/config.ts";
import { Context, fromContext, toContext, withContext } from "./context/context.ts";

import { useFileSystem } from "./utils/filesystem.ts";
import { formatBuildResult } from "./build.ts";
import { explain } from "./engine/notice.ts";

import { BUILD_ERROR, dispatchEvent } from "./configs/events.ts";
import { DEFAULT_CDN_HOST, getCDNUrl } from "./utils/cdn-format.ts";

import { AsyncDisposableStack } from "@bundle/utils/dispose";

/**
 * Long-lived build context with Explicit Resource Management support.
 *
 * Extends esbuild's `BuildContext` with `Disposable` and `AsyncDisposable`,
 * enabling `using` / `await using` for automatic cleanup of the esbuild
 * context, per-build abort controller, and registered scope resources.
 *
 * @example
 * ```ts
 * await using ctx = await context({ entryPoints: ["/index.tsx"] }, { engine, files });
 * const r1 = await rebuild(ctx);
 * // … modify VFS …
 * const r2 = await rebuild(ctx);
 * // ← esbuild context disposed, background fetches aborted at end of scope
 * ```
 */
export interface BuildContext extends ESBUILD.BuildContext, AsyncDisposable, Disposable {
  state: Context<LocalState>;
  engine: Esbuild;
};

/**
 * Create a build that can run again after its files change.
 *
 * Only esbuild can do this. Keep `files` to change source files between
 * rebuilds.
 */
export async function context(opts: BuildConfig, { engine, files = useFileSystem(), cache }: BuildHost<Esbuild>): Promise<BuildContext> {
  // -- Per-build resource lifecycle -------------------------------------------
  // Create (or reuse) per-build resources, and ensure abort fires on dispose.
  //
  // IMPORTANT — registration order matters for LIFO disposal:
  //   1. `defer(() => abortController.abort())`                    (registered FIRST, below)
  //   2. Plugins `scope.adopt(bgPromise, awaiter)` during rebuild  (registered mid-rebuild)
  //
  // LIFO disposal runs #2 first (adopt awaiters drain background
  // promises, allowing in-flight `cache.put()` ops to complete
  // naturally), then #1 (abort fires as final cleanup for anything
  // still lingering).
  //
  // This prevents leaked `op_cache_put` / `fetchCancelHandle` /
  // `CacheResponseResource` handles.
  const disposables = new AsyncDisposableStack();
  const abortController = new AbortController();

  // Register abort FIRST so it sits at the BOTTOM of the LIFO stack
  // → fires LAST on dispose (after all adopted promises settle).
  disposables.defer(async () => {
    abortController.abort();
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
  let context_result: ESBUILD.BuildContext;

  try {
    try {
      context_result = await engine.context({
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
        plugins: [
          AliasPlugin(StateContext),
          ExternalPlugin(StateContext),
          TarballPlugin(StateContext),
          PackagePlugin(StateContext),
          VirtualFileSystemPlugin(StateContext),
          HttpPlugin(StateContext),
          CdnPlugin(withContext({ origin: host }, StateContext)),
        ],
        ...esbuildOpts,
        // After the options of the caller, which would replace the defaults as a whole. Without `NODE_ENV`,
        // packages build in development mode.
        define: {
          "__NODE__": "false",
          "process.env.NODE_ENV": "\"production\"",
          ...esbuildOpts.define,
        },
      });
    } catch (e) {
      throw await explain(engine, e);
    }

    // abort was already registered at the BOTTOM of the LIFO stack
    // (see top of function) — no second registration needed here.

    return {
      state: StateContext,
      engine,
      ...context_result,

      /**
       * Synchronous dispose — fires cleanup without awaiting.
       * Prefer `await using` for complete cleanup.
       */
      [Symbol.dispose]() {
        void dispose(this as BuildContext);
      },

      /**
       * Async dispose — awaits full cleanup (esbuild context + abort + scope).
       * Used by `await using ctx = await context(...)`.
       */
      async [Symbol.asyncDispose]() {
        await dispose(this as BuildContext);
        // Yield a macrotask for Deno runtime resource finalization.
        await new Promise<void>(r => setTimeout(r, 0));
      },
    }
  } catch (e) {
    // Context creation failed — abort is already registered in the defer,
    // but we call it explicitly here for immediate cancellation.
    abortController.abort();
    // Caller won't receive a disposable context — clean up before re-throwing.
    try { await disposables.disposeAsync(); } catch { /* don't mask the original error */ }

    const err = e as Error;
    if (!("msgs" in err)) {
      dispatchEvent(BUILD_ERROR, err);
    }

    throw e;
  }
}

export async function rebuild(ctx: BuildContext): Promise<DisposableBuildResult> {
  const { state: StateContext } = ctx;
  let build_result: ESBUILD.BuildResult;

  const disposables = fromContext("scope", StateContext);

  try {
    try {
      // Clear the assets, failedExtensionChecks, and failedManifestUrls
      ctx.state.target.assets.length = 0;
      ctx.state.target.failedExtensionChecks.clear();
      ctx.state.target.failedManifestUrls.clear();
      ctx.state.target.sideEffectsMatchersCache.clear();
      // ctx.state.target.filesystem?.clear?.();
      // ctx.state.target.packageManifests.clear();

      build_result = await ctx.rebuild();
    } catch (e) {
      throw await explain(ctx.engine, e);
    }

    const formatted = await formatBuildResult({
      state: StateContext,
      engine: ctx.engine,
      ...build_result
    });

    // Disposal is idempotent — safe to call multiple times.
    // The flag prevents double-dispose if the caller calls both
    // `[Symbol.dispose]()` and later `[Symbol.asyncDispose]()`.
    return Object.assign(formatted, {
      [Symbol.dispose]() { void disposables.disposeAsync() },
      [Symbol.asyncDispose]() { return disposables.disposeAsync() },
    });
  } catch (e) {
    // Caller won't receive a disposable result — clean up before re-throwing.
    try { await disposables.disposeAsync(); } catch { /* don't mask the original error */ }

    const err = e as Error;
    if (!("msgs" in err)) {
      dispatchEvent(BUILD_ERROR, err);
    }

    throw e;
  }
}

export async function cancel(ctx: BuildContext): Promise<void> {
  try {
    try {
      await ctx.cancel();

      // Dispose per-build resources (aborts background fetches, etc.)
      const disposables = fromContext("scope", ctx.state);
      if (disposables) {
        await disposables.disposeAsync();
      }
    } catch (e) {
      throw await explain(ctx.engine, e);
    }
  } catch (e) {
    const err = e as Error;
    if (!("msgs" in err)) {
      dispatchEvent(BUILD_ERROR, err);
    }

    throw e;
  }
}

export async function dispose(ctx: BuildContext): Promise<void> {
  try {
    try {
      await ctx?.dispose?.();

      // Dispose per-build resources (aborts background fetches, etc.)
      const disposables = fromContext("scope", ctx.state);
      if (disposables) {
        await disposables.disposeAsync();
      }
    } catch (e) {
      throw await explain(ctx.engine, e);
    }
  } catch (e) {
    const err = e as Error;
    if (!("msgs" in err)) {
      dispatchEvent(BUILD_ERROR, err);
    }

    throw e;
  }
}
