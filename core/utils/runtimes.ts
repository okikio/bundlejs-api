import type { BuildConfig, ESBUILD } from "../types.ts";
import type { ResolverConditionInputs } from "@bundle/utils/resolve-conditions";
import { RESOLVE_EXTENSIONS } from "./loader.ts";

/** Where the output runs. */
export type RuntimeName = "browser" | "node" | "deno" | "bun" | "workerd" | "edge-light" | "react-native" | "react-native-android" | "electron" | "neutral";

/** What a runtime has, so that a build adds only what is missing. */
export interface RuntimeType {
  /** Settings for `exports` and for the main fields of a package. */
  readonly resolve: Pick<ResolverConditionInputs, "platform" | "runtime">;
  /** Built-in modules of Node that the runtime has: all of them, or only these. */
  readonly builtins: true | readonly string[];
  /** Globals of Node that the runtime does not have. */
  readonly missing: readonly string[];
  /** Settings that the caller can replace. */
  readonly defaults?: Pick<BuildConfig, "cdn"> & Pick<ESBUILD.BuildOptions, "jsx" | "define" | "resolveExtensions">;
}

const NODE_GLOBALS = ["Buffer", "process", "setImmediate", "clearImmediate"];

/**
 * React Native, for one system. It has `process` and `setImmediate`.
 *
 * `./View` is `View.ios.js`, then `View.native.js`, then `View.js`. A CDN would answer most of these with "not found", so
 * the files come from the tarball of the package.
 */
function toNative(system: string): RuntimeType {
  return {
    resolve: { platform: "neutral", runtime: "react-native" },
    builtins: [],
    missing: ["Buffer"],
    defaults: { cdn: "npm", jsx: "automatic", define: { __DEV__: "false" }, resolveExtensions: [system, ".native", ""].flatMap((ending) => RESOLVE_EXTENSIONS.map((extension) => ending + extension)) },
  };
}

export const RUNTIMES: Readonly<Record<RuntimeName, RuntimeType>> = {
  browser: { resolve: { platform: "browser" }, builtins: [], missing: NODE_GLOBALS },
  neutral: { resolve: { platform: "neutral" }, builtins: [], missing: NODE_GLOBALS },
  node: { resolve: { platform: "node" }, builtins: true, missing: [] },
  deno: { resolve: { platform: "node", runtime: "deno" }, builtins: true, missing: [] },
  bun: { resolve: { platform: "node", runtime: "bun" }, builtins: true, missing: [] },
  electron: { resolve: { platform: "node", runtime: "electron-main" }, builtins: true, missing: [] },
  // With the flag `nodejs_compat`
  workerd: { resolve: { platform: "browser", runtime: "workerd" }, builtins: true, missing: [] },
  "edge-light": {
    resolve: { platform: "browser", runtime: "edge-light" },
    builtins: ["async_hooks", "assert", "buffer", "events", "util"],
    missing: NODE_GLOBALS,
  },
  "react-native": toNative(".ios"),
  "react-native-android": toNative(".android"),
};

/** Without the ones that need the prefix `node:`, such as `node:test`. */
const BUILTINS = new Set([
  "assert", "assert/strict", "async_hooks", "buffer", "child_process", "cluster", "console", "constants", "crypto", "dgram",
  "diagnostics_channel", "dns", "dns/promises", "domain", "events", "fs", "fs/promises", "http", "http2", "https", "inspector",
  "inspector/promises", "module", "net", "os", "path", "path/posix", "path/win32", "perf_hooks", "process", "punycode",
  "querystring", "readline", "readline/promises", "repl", "stream", "stream/consumers", "stream/promises", "stream/web",
  "string_decoder", "sys", "timers", "timers/promises", "tls", "trace_events", "tty", "url", "util", "util/types", "v8", "vm",
  "wasi", "worker_threads", "zlib",
]);

/**
 * Name of a built-in module, without `node:`.
 *
 * `events/` and `util/util.js` are files of npm packages, so they are not built-in modules.
 */
export function toBuiltin(specifier: string): string | undefined {
  if (specifier.startsWith("node:")) return specifier.slice(5);
  return BUILTINS.has(specifier) ? specifier : undefined;
}

export function hasBuiltin({ builtins }: RuntimeType, name: string): boolean {
  return builtins === true || builtins.includes(name);
}

/** Modules that only exist inside one runtime. No registry has them. */
export const isPrivate = (specifier: string): boolean => /^(?:cloudflare|workerd|bun|electron):|^(?:bun|electron)$/u.test(specifier);
