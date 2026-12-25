import type { ESBUILD } from "../types.ts";
import { globToRegExp } from "@std/path/posix/glob-to-regexp";
import { toBabel } from "./babel.ts";

/**
 * A compiler that a project brings.
 *
 * @example A file of the project that uses a package
 * ```ts
 * { files: "**\/*.graphql", use: "/tools/graphql.ts", loader: "js" }
 * ```
 *
 * ```ts
 * // /tools/graphql.ts
 * import { parse } from "graphql@16";
 * export default ({ code }) => ({ code: `export default ${JSON.stringify(parse(code))}` });
 * ```
 *
 * @example A plugin that exists already
 * ```ts
 * { files: "**\/*.tsx", use: "@emotion/babel-plugin", as: "babel" }
 * { files: "**\/*.svg", use: "@svgr/rollup", as: "rollup", loader: "jsx" }
 * ```
 */
export interface ProjectCompilerType {
  /** Which files it reads, as a glob from the root: `**\/*.graphql`. Files of packages are never in it. */
  readonly files: string;
  /** What to import: a package, with or without a version, or the full path of a file in the project. */
  readonly use: string;
  /**
   * What the import is.
   *
   * - `compiler`: a function that gets `{ path, code, options }` and returns `{ code, css, loader, warnings }`.
   * - `babel`, `babel-preset`: a plugin or a preset of Babel.
   * - `rollup`: a function that makes a plugin of Rollup, Vite or unplugin. Only its `load` and `transform` run, and
   *   `fs` has the files of the project.
   */
  readonly as?: "compiler" | "babel" | "babel-preset" | "rollup";
  /** Name of the export, if it is not the default one. */
  readonly name?: string;
  readonly options?: unknown;
  /**
   * How to read the result. With it, no other compiler reads the file again.
   *
   * Without it the result has the language of the file: a plugin can change a `.tsx` file, and Solid still compiles it.
   */
  readonly loader?: ESBUILD.Loader;
  /**
   * Let the compiler run the file, with `await load()`. It returns the exports.
   *
   * For files that are code for the build, such as the styles of vanilla-extract.
   */
  readonly run?: boolean;
}

export const toFilter = ({ files }: ProjectCompilerType): RegExp => globToRegExp(files.replace(/^(?!\/)/u, "/"), { extended: true, globstar: true });

const COMPILER = (from: string, name: string, path?: string) => `
import * as given from ${JSON.stringify(from)};
const compile = given[${JSON.stringify(name)}];
if (typeof compile !== "function") throw new Error(${JSON.stringify(`${from} has no function with the name ${name}.`)});
export default (input) => compile({ ...input${path ? `, load: () => import(${JSON.stringify(path)})` : ""} });`;

/** The part of a Rollup plugin that works on one file. Vite and unplugin make plugins with the same shape. */
const ROLLUP = (from: string, name: string) => `
import fs from "node:fs";
import * as given from ${JSON.stringify(from)};
const make = given[${JSON.stringify(name)}]?.default ?? given[${JSON.stringify(name)}];
let plugins;
const toHandler = (hook) => typeof hook === "function" ? hook : hook?.handler;
const toCode = (result) => typeof result === "string" ? result : result?.code;
export default async ({ path, code, options, files }) => {
  // Many plugins read their file themselves. \`fs\` is in memory here.
  for (const [name, text] of Object.entries({ ...files, [path]: code })) {
    fs.mkdirSync(name.replace(/[^/]*$/, ""), { recursive: true });
    fs.writeFileSync(name, text);
  }
  const warnings = [];
  const toText = (message) => typeof message === "string" ? message : message.message;
  const context = {
    warn: (message) => void warnings.push(toText(message)), info() {}, debug() {}, addWatchFile() {}, getWatchFiles: () => [],
    error: (message) => { throw message instanceof Error ? message : new Error(toText(message)); },
    meta: { rollupVersion: "4.0.0", watchMode: false },
  };
  if (!plugins) {
    plugins = [make(options)].flat(Infinity).filter(Boolean);
    const config = { root: "/", base: "/", command: "build", mode: "production", isProduction: true, plugins, build: { sourcemap: false }, logger: { info() {}, warn: context.warn, error: context.warn } };
    for (const plugin of plugins) await toHandler(plugin.configResolved)?.call(context, config);
    for (const plugin of plugins) await toHandler(plugin.buildStart)?.call(context, {});
  }
  let changed = false;
  for (const plugin of plugins) {
    const loaded = toCode(await toHandler(plugin.load)?.call(context, path, {}));
    if (loaded !== undefined) { code = loaded; changed = true; break; }
  }
  for (const plugin of plugins) {
    const next = toCode(await toHandler(plugin.transform)?.call(context, code, path, {}));
    if (next !== undefined) { code = next; changed = true; }
  }
  if (!changed) warnings.push(${JSON.stringify(from)} + " did not change " + path + ".");
  return { code, warnings };
};`;

/** Write the module that runs a compiler of the project. `path` is the file, if the compiler may run it. */
export function toProgram({ use, as = "compiler", name = "default", run = false }: ProjectCompilerType, path: string): string {
  switch (as) {
    case "babel":
      return toBabel(use);
    case "babel-preset":
      return toBabel(use, "presets");
    case "rollup":
      return ROLLUP(use, name);
    case "compiler":
      return COMPILER(use, name, run ? path : undefined);
  }
}
