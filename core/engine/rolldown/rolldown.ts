import type { ModuleInfo, OutputAsset, OutputChunk, Plugin as RolldownPlugin, PluginContext, rolldown as rolldownType, VERSION } from "rolldown";
import type { ESBUILD } from "../../types.ts";
import type { BuildInputType, BuildOutputType, Engine } from "../engine.ts";

import { encodeBase64 } from "@std/encoding/base64";
import { contentType } from "@std/media-types";
import { basename, extname } from "@std/path/posix";
import { Chain, FILE_NAMESPACE, type ModuleType } from "../chain.ts";
import { report, toMetafile } from "./metafile.ts";
import { toRolldown } from "./options.ts";

/** The parts of the rolldown package that the engine needs. */
export interface RolldownModule {
  rolldown: typeof rolldownType;
  VERSION: typeof VERSION;
}

/**
 * rolldown as an {@link Engine}.
 *
 * It runs the same plugins as esbuild. It is often a better fit for one export
 * of a large package, because it does not load re-exported files that nothing
 * uses.
 *
 * The host passes the package, and with it chooses the binary: `rolldown` is
 * native, and `@rolldown/browser` is WASM. `core` does not depend on either.
 *
 * It cannot bundle CSS, and fails with an error for it. It has no `metafile` of its own, so {@link toMetafile} makes
 * one from its chunks.
 *
 * @example
 * ```ts
 * import * as rolldown from "rolldown";
 *
 * await using result = await build(options, { engine: new Rolldown(rolldown), files });
 * ```
 */
export class Rolldown implements Engine {
  readonly name = "rolldown";
  readonly version: string;
  readonly #rolldown: RolldownModule["rolldown"];

  constructor({ rolldown, VERSION }: RolldownModule) {
    this.version = VERSION;
    this.#rolldown = rolldown;
  }

  async build(input: BuildInputType): Promise<BuildOutputType> {
    const { input: inputOptions, output: outputOptions } = toRolldown(input);
    const chain = await Chain.open(input.plugins, input);
    const graph = new Map<string, ModuleInfo>();
    try {
      const bundle = await this.#rolldown({ ...inputOptions, cwd: "/", plugins: [adapt(chain, input.alias ?? {}, input.metafile ? graph : undefined)] });
      try {
        const { output } = await bundle.generate(outputOptions);
        return {
          errors: [],
          warnings: distinct(chain.warnings) as ESBUILD.Message[],
          outputFiles: await Promise.all(output.map(toFile)),
          ...input.metafile ? { metafile: toMetafile(output, graph) } : {},
        } as unknown as BuildOutputType;
      } finally {
        await bundle.close();
      }
    } catch (error) {
      throw toFailure(error, chain.warnings);
    }
  }

  format(messages: ESBUILD.PartialMessage[], { kind }: ESBUILD.FormatMessagesOptions): Promise<string[]> {
    const symbol = kind === "error" ? "✘ [ERROR]" : "▲ [WARNING]";
    return Promise.resolve(messages.map(({ text = "", location }) => {
      if (!location) return `${symbol} ${text}\n`;
      const { file, line, column, lineText } = location;
      return `${symbol} ${text}\n\n    ${file}:${line}:${column}:\n${lineText ? `      ${line} │ ${lineText}\n` : ""}`;
    }));
  }

  analyze(metafile: ESBUILD.Metafile): Promise<string> {
    return Promise.resolve(report(metafile));
  }

  /** Nothing to close. Each build closes its own bundle. */
  [Symbol.asyncDispose](): Promise<void> {
    return Promise.resolve();
  }
}

/** Error that carries esbuild's messages, because rolldown would keep only its text. */
class SourceError extends Error {
  constructor(readonly messages: ESBUILD.PartialMessage[]) {
    super(messages.map(({ text }) => text).join("\n"));
  }
}

/** One rolldown plugin that asks the whole chain. rolldown calls it for each import and each module. */
function adapt(chain: Chain, alias: Record<string, string>, graph?: Map<string, ModuleInfo>): RolldownPlugin {
  /**
   * What the plugins said about each module, by rolldown's module ID. An ID is
   * only text, but the plugins need their `pluginData` back.
   */
  const modules = new Map<string, ModuleType>();
  const fail = (messages: ESBUILD.PartialMessage[]): never => {
    throw new SourceError(messages);
  };

  const entries = new Set<string>();

  return {
    name: "bundlejs",
    ...graph ? { moduleParsed: (info) => void graph.set(info.id, info) } : {},
    async resolveId(path, importerId, { isEntry, kind }) {
      const importer = importerId === undefined ? undefined : modules.get(importerId);
      const found = await chain.resolve(rename(path, alias), {
        importer: importer?.path,
        namespace: importer?.namespace,
        resolveDir: importer?.resolveDir ?? "/",
        pluginData: importer?.pluginData,
        kind: isEntry ? "entry-point" : kind as ESBUILD.ImportKind,
      });
      if (found.errors.length) return fail(found.errors);
      if (found.external) return { id: found.path, external: true };

      const id = toId(found);
      // The first import of a module decides, as in esbuild.
      if (!modules.has(id)) modules.set(id, { ...found, resolveDir: "" });
      if (isEntry) entries.add(id);
      return { id, moduleSideEffects: found.sideEffects ? undefined : false };
    },

    async load(id) {
      const module = modules.get(id);
      const loaded = module && await chain.load(module);
      if (!loaded) return;
      if (loaded.errors?.length) return fail(loaded.errors);

      const { contents = "", loader = "js" } = loaded;
      switch (loader) {
        case "css":
        case "local-css":
          return fail([{ text: `rolldown cannot bundle CSS: ${module.path}. Use esbuild for this package.` }]);
        case "file":
        case "copy": {
          const source = toBytes(contents);
          const fileName = `${basename(module.path, extname(module.path))}-${await digest(source)}${extname(module.path)}`;
          this.emitFile({ type: "asset", fileName, source });
          return { code: `export default ${JSON.stringify(`./${fileName}`)};`, moduleType: "js" };
        }
        // rolldown takes source as text, which would damage these bytes.
        case "dataurl":
          return toModule(`data:${contentType(extname(module.path)) ?? "application/octet-stream"};base64,${encodeBase64(toBytes(contents))}`);
        case "base64":
          return toModule(encodeBase64(toBytes(contents)));
        default: {
          const code = toText(contents);
          const isEntry = entries.has(id) && /^tsx?$/u.test(loader);
          return { code: isEntry ? await dropMissingDefaults(this, id, code) : code, moduleType: toModuleType(loader, module.path) };
        }
      }
    },
  };
}

/** `export { default } from "x"` and `export { default as y } from "x"`, as a statement of its own. */
const DEFAULT_EXPORT = /^export\s*\{\s*default(?:\s+as\s+[\w$]+)?\s*\}\s*from\s*(["'])(?<specifier>[^"'\n]+)\1;?/gmu;

/**
 * Remove a default export from an entry file when the package has none.
 *
 * An entry that exports a whole package always has this line, because nobody knows yet if there is a default. esbuild
 * drops it in TypeScript, where it could be a type. rolldown stops with an error, so ask it what the package exports.
 * A CommonJS package always has a default.
 */
async function dropMissingDefaults(context: PluginContext, importer: string, code: string): Promise<string> {
  const missing = new Set<string>();
  await Promise.all([...code.matchAll(DEFAULT_EXPORT)].map(async ([statement, , specifier]) => {
    // rolldown leaves out the plugin that asks, and this is the only one
    const found = await context.resolve(specifier!, importer, { skipSelf: false });
    if (!found || found.external) return;
    const { inputFormat, exports } = await context.load({ id: found.id, moduleSideEffects: found.moduleSideEffects });
    if (inputFormat === "es" && !exports.includes("default")) missing.add(statement);
  }));
  return code.replace(DEFAULT_EXPORT, (statement) => missing.has(statement) ? "" : statement);
}

/** Replace a package name, with or without a path after it. rolldown has this option too, but only for its own resolver. */
function rename(path: string, alias: Record<string, string>): string {
  for (const [from, to] of Object.entries(alias)) {
    if (path === from || path.startsWith(`${from}/`)) return to + path.slice(from.length);
  }
  return path;
}

/**
 * ID that is unique for a module. rolldown's own resolver never sees it, so it does not need the usual `\0` in front.
 * With `\0`, rolldown leaves the module out of the source map.
 */
function toId({ namespace, path, suffix }: ESBUILD.ResolveResult): string {
  return `${namespace === FILE_NAMESPACE ? "" : `${namespace}:`}${path}${suffix}`;
}

/**
 * bundlejs loads JavaScript as TypeScript, because some packages publish types
 * in `.js` files. rolldown's TypeScript parser rejects some valid JavaScript,
 * such as `three`, so the file extension decides here.
 */
function toModuleType(loader: string, path: string): string {
  if (loader === "default") return "js";
  if (!/\.[mc]?jsx?(?:\?|$)/.test(path)) return loader;
  return loader.replace(/^ts/, "js");
}

const toModule = (value: string) => ({ code: `export default ${JSON.stringify(value)};`, moduleType: "js" });
const toBytes = (contents: string | Uint8Array) => typeof contents === "string" ? new TextEncoder().encode(contents) : contents;
const toText = (contents: string | Uint8Array) => typeof contents === "string" ? contents : new TextDecoder().decode(contents);

/** Short content hash for a file name. */
async function digest(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(hash.subarray(0, 4), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** rolldown can ask twice for one import, and then a plugin warns twice. */
function distinct(messages: ESBUILD.PartialMessage[]): ESBUILD.PartialMessage[] {
  return [...new Map(messages.map((message) => [JSON.stringify([message.text, message.location]), message])).values()];
}

async function toFile(file: OutputAsset | OutputChunk): Promise<ESBUILD.OutputFile> {
  const bytes = toBytes(file.type === "chunk" ? file.code : file.source);
  // Native rolldown returns a Node `Buffer`. Callers expect the same type on every engine.
  const contents = new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
  return { path: `/${file.fileName}`, contents, hash: await digest(contents), get text() { return toText(contents); } };
}

/** Give rolldown's errors esbuild's shape, so that callers report both in one way. */
function toFailure(error: unknown, warnings: ESBUILD.PartialMessage[]): unknown {
  // rolldown collects all errors of a build in `errors`. An error that a plugin threw is in `cause`.
  const { errors } = error as { errors?: Error[] };
  if (!errors) return error;

  const messages = errors.flatMap((entry): ESBUILD.PartialMessage[] => {
    const source = [entry, entry.cause].find((value) => value instanceof SourceError);
    if (source) return source.messages;
    const { id, loc } = entry as { id?: string; loc?: { file?: string; line: number; column: number } };
    const file = (loc?.file ?? id)?.replace(/^\0/, "");
    return [{ text: entry.message, location: file && loc ? { file, line: loc.line, column: loc.column } : null }];
  });
  return Object.assign(new Error(messages[0]?.text, { cause: error }), { errors: messages, warnings });
}
