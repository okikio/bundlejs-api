/**
 * Connect the output to the runtime that it is for.
 *
 * - A built-in module that the runtime has stays an import, as `node:path`. Deno and Cloudflare need the prefix.
 * - `require("path")` in an ES module goes through a small module that imports it, because `require` does not exist there.
 * - A global of Node that the runtime does not have comes from a package, if the build asks for polyfills.
 * - A built-in module that the runtime does not have comes from a package too, or stays an import without polyfills.
 */
import type { Context } from "../context/context.ts";
import type { BuildInputType, Plugin } from "../engine/engine.ts";
import type { LocalState } from "../types.ts";
import type { RuntimeType } from "../utils/runtimes.ts";
import { fromContext } from "../context/context.ts";
import { toPolyfill, toProperty } from "../utils/polyfills.ts";
import { hasBuiltin, isPrivate, RUNTIMES, toBuiltin } from "../utils/runtimes.ts";

/** A CommonJS module that has the value of a built-in module. */
const REQUIRED = "runtime-required";
/** The same as an ES module. Only that can import. */
const IMPORTED = "runtime-imported";
/** A built-in module that is one property of another, such as `fs/promises`. */
const PROPERTY = "runtime-property";
const GLOBAL = "bundlejs:global-";

/** Where each global comes from. The slash means the npm package, and not the built-in module. */
const SOURCES: Readonly<Record<string, string>> = {
  Buffer: `export { Buffer } from "buffer/";`,
  process: `export { default as process } from "process/browser.js";`,
  setImmediate: `export { setImmediate } from "timers-browserify";`,
  clearImmediate: `export { clearImmediate } from "timers-browserify";`,
};

/** CommonJS has these. In an ES module they are properties of `import.meta`. */
const FOLDERS = {
  __dirname: "export const __dirname = import.meta.dirname;",
  __filename: "export const __filename = import.meta.filename;",
};

/** Code for each global that the output needs and the runtime does not have. */
function toGlobals({ missing, resolve }: RuntimeType, isModule: boolean, polyfill: boolean): Readonly<Record<string, string>> {
  return {
    ...isModule && resolve.platform === "node" ? FOLDERS : {},
    ...polyfill ? Object.fromEntries(missing.map((name) => [name, SOURCES[name]!])) : {},
  };
}

export function RuntimePlugin<T>(StateContext: Context<LocalState<T>>): Pick<BuildInputType, "globals"> & { readonly plugin: Plugin } {
  const { runtime, polyfill = false, esbuild } = fromContext("config", StateContext)!;
  const name = runtime ?? (esbuild?.platform === "node" ? "node" : undefined);
  const isModule = (esbuild?.format ?? "esm") === "esm";
  const target = RUNTIMES[name ?? "browser"];
  const globals = toGlobals(target, isModule, polyfill);
  const { external = [] } = esbuild ?? {};

  const plugin: Plugin = {
    name: "runtime",
    setup(build) {
      // An unused global leaves nothing in the output
      build.onResolve({ filter: /^bundlejs:global-/ }, ({ path }) => ({ path: path.slice(GLOBAL.length), namespace: GLOBAL, sideEffects: false }));
      build.onLoad({ filter: /.*/, namespace: GLOBAL }, ({ path }) => ({ contents: globals[path], loader: "js" }));

      build.onResolve({ filter: /.*/ }, async ({ path, kind, namespace, importer, resolveDir, pluginData }) => {
        if (namespace === REQUIRED) return { path, namespace: IMPORTED };
        // Without this, esbuild keeps the package of a global that no code uses
        if (namespace === GLOBAL) return { ...await build.resolve(path, { kind, importer, resolveDir }), sideEffects: false };

        const builtin = toBuiltin(path);
        const isNative = builtin !== undefined && name !== undefined && hasBuiltin(target, builtin);
        if (builtin !== undefined && !isNative && !external.includes(path) && !external.includes(builtin)) {
          if (!polyfill || !toPolyfill(builtin)) return { path, external: true };
          if (builtin === "path" || toProperty(builtin)) return { path: builtin, namespace: PROPERTY };
          return await build.resolve(toPolyfill(builtin)!, { kind, namespace, importer, resolveDir, pluginData });
        }
        if (!isNative && !isPrivate(path)) return;

        const id = isNative ? `node:${builtin}` : path;
        const isRequired = kind === "require-call" && isModule && !external.includes(path);
        return isRequired ? { path: id, namespace: REQUIRED } : { path: id, external: true };
      });

      build.onLoad({ filter: /.*/, namespace: PROPERTY }, ({ path }) => {
        // The package has `win32: null`, and picomatch reads `win32.sep` as soon as it starts
        if (path === "path") return { contents: `const path = require("path-browserify"); path.win32 ??= path; module.exports = path;`, loader: "js" };
        const [module, property] = toProperty(path)!;
        return { contents: `module.exports = require("node:${module}").${property};`, loader: "js" };
      });
      build.onLoad({ filter: /.*/, namespace: REQUIRED }, ({ path }) => ({
        contents: path.startsWith("node:") ? `module.exports = require(${JSON.stringify(path)}).default;` : `module.exports = require(${JSON.stringify(path)});`,
        loader: "js",
      }));
      build.onLoad({ filter: /.*/, namespace: IMPORTED }, ({ path }) => ({
        contents: path.startsWith("node:") ? `export { default } from ${JSON.stringify(path)};` : `export * from ${JSON.stringify(path)};`,
        loader: "js",
      }));
    },
  };
  const names = Object.keys(globals);
  return { plugin, ...names.length ? { globals: Object.fromEntries(names.map((name) => [name, GLOBAL + name])) } : {} };
}
