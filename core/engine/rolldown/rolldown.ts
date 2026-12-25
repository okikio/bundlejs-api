import type { ModuleInfo, OutputAsset, OutputChunk, Plugin as RolldownPlugin, PluginContext, rolldown as rolldownType, VERSION, RolldownLog } from "rolldown";
import type { ESBUILD } from "../../types.ts";
import type { BuildInputType, BuildOutputType, Engine } from "../engine.ts";

import { encodeBase64 } from "@std/encoding/base64";
import { contentType } from "@std/media-types";
import { basename, extname } from "@std/path/posix";
import { Chain, FILE_NAMESPACE, type ModuleType } from "../chain.ts";
import { report, toMetafile } from "./metafile.ts";
import { type DataType, readData } from "./data.ts";
import { SourceError } from "./error.ts";
import { Styles } from "./styles.ts";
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
 * It has no CSS bundler and no `metafile`. {@link Styles} sends CSS to another engine, and {@link toMetafile} makes a
 * metafile from the chunks.
 *
 * @example
 * ```ts
 * import * as rolldown from "rolldown";
 *
 * const engine = new Rolldown(rolldown, { css: new Esbuild() });
 * await using result = await build(options, { engine, files });
 * ```
 */
export class Rolldown implements Engine {
  readonly name = "rolldown";
  readonly version: string;
  readonly #rolldown: RolldownModule["rolldown"];
  readonly css: Engine | undefined;
  readonly defer = true;

  /** `css` bundles the CSS files. The host owns it. Without it, a package with CSS fails. */
  constructor({ rolldown, VERSION }: RolldownModule, { css }: { css?: Engine } = {}) {
    this.version = VERSION;
    this.css = css;
    this.#rolldown = rolldown;
  }

  async build(input: BuildInputType): Promise<BuildOutputType> {
    const { input: inputOptions, output: outputOptions } = toRolldown(input);
    const chain = await Chain.open(input.plugins, input);
    const graph = new Map<string, ModuleInfo>();
    const styles = new Styles(chain, input, this.css);
    const logs: ESBUILD.PartialMessage[] = [];
    try {
      const bundle = await this.#rolldown({ ...inputOptions, cwd: "/",
        onLog: (level, log) => void (level === "warn" && logs.push(toMessage(log))),
        plugins: [adapt(chain, styles, input.alias ?? {}, input.metafile ? graph : undefined)] });
      try {
        const { output } = await bundle.generate(outputOptions);
        const css = await bundleStyles(output, styles);
        return {
          errors: [],
          warnings: distinct([...chain.warnings, ...logs, ...css.flatMap(({ built }) => built.warnings)]) as ESBUILD.Message[],
          outputFiles: [...await Promise.all(output.map(toFile)), ...css.flatMap(({ built }) => built.outputFiles)],
          ...input.metafile ? { metafile: css.reduce(addStyles, toMetafile(output, graph)) } : {},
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

/** One rolldown plugin that asks the whole chain. rolldown calls it for each import and each module. */
function adapt(chain: Chain, styles: Styles, alias: Record<string, string>, graph?: Map<string, ModuleInfo>): RolldownPlugin {
  /**
   * What the plugins said about each module, by rolldown's module ID. An ID is
   * only text, but the plugins need their `pluginData` back.
   */
  const modules = new Map<string, ModuleType>();
  const fail = (messages: ESBUILD.PartialMessage[]): never => {
    throw new SourceError(messages);
  };

  const entries = new Set<string>();
  const data = new Map<string, DataType>();
  /** What an entry exports with `export *`: the text of the import, and then the ID. */
  const starred = new Set<string>();
  const whole = new Set<string>();

  return {
    name: "bundlejs",
    ...graph ? { moduleParsed: (info) => void graph.set(info.id, info) } : {},
    async resolveId(path, importerId, { isEntry, kind, attributes }) {
      const inline = readData(path);
      if (inline) {
        data.set(path, inline);
        modules.set(path, { path, namespace: FILE_NAMESPACE, suffix: "", pluginData: undefined, resolveDir: "/" });
        return { id: path };
      }
      const importer = importerId === undefined ? undefined : modules.get(importerId);
      const found = await chain.resolve(rename(path, alias), {
        importer: importer?.path,
        namespace: importer?.namespace,
        resolveDir: importer?.resolveDir ?? "/",
        pluginData: importer?.pluginData,
        kind: isEntry ? "entry-point" : kind as ESBUILD.ImportKind,
        with: attributes,
      });
      if (found.errors.length) return fail(found.errors);
      if (found.external) return { id: found.path, external: true };

      const id = toId(found);
      // The first import of a module decides, as in esbuild.
      if (!modules.has(id)) modules.set(id, { ...found, resolveDir: "" });
      if (isEntry) entries.add(id);
      if (importerId !== undefined && entries.has(importerId) && starred.has(path)) whole.add(id);
      return { id, moduleSideEffects: found.sideEffects ? undefined : false };
    },

    async load(id) {
      // rolldown adds the attributes to the ID that it gets from `resolveId`
      id = id.replace(/\?attributes=.*$/u, "");
      const module = modules.get(id);
      const loaded = module && (data.get(id) ?? await chain.load(module));
      if (!loaded) return;
      if (loaded.errors?.length) return fail(loaded.errors);

      const { contents = "", loader = "js" } = loaded;
      switch (loader) {
        case "css":
        case "local-css":
          // Without `no-treeshake`, rolldown drops a file that no code uses, and with it the order of the CSS
          return { code: await styles.add(id, module, loader, contents), moduleType: "js", moduleSideEffects: loader === "css" ? "no-treeshake" : true };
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
        case "binary":
          return { code: `export default /* @__PURE__ */ Uint8Array.from(atob("${encodeBase64(toBytes(contents))}"), (char) => char.charCodeAt(0));`, moduleType: "js" };
        case "base64":
          return toModule(encodeBase64(toBytes(contents)));
        default: {
          const code = toText(contents);
          const isEntry = entries.has(id) && /^tsx?$/u.test(loader);
          // The names of these exports are only known when the code runs, so rolldown would drop the whole package
          if (entries.has(id)) for (const { groups } of code.matchAll(EVERY_EXPORT)) starred.add(groups!.specifier!);
          const isKept = whole.has(id) && isCommonJs(code);
          return { ...isKept ? { moduleSideEffects: "no-treeshake" as const } : {}, code: isEntry ? await dropMissingDefaults(this, styles, id, code) : code, moduleType: toModuleType(loader, module.path) };
        }
      }
    },
  };
}

/** `export * from "x"` */
const EVERY_EXPORT = /(?<![\w$.])export\s*\*\s*from\s*(["'])(?<specifier>[^"'\n]+)\1/gu;
const isCommonJs = (code: string) => /\bexports\b/u.test(code) && !/^\s*(?:import|export)\b/mu.test(code);

/** `export { default } from "x"` and `export { default as y } from "x"`, as a statement of its own. */
const DEFAULT_EXPORT = /(?<![\w$.])export\s*\{\s*default(?:\s+as\s+[\w$]+)?\s*\}\s*from\s*(["'])(?<specifier>[^"'\n]+)\1;?/gu;

/**
 * Remove a default export from an entry file when the package has none.
 *
 * An entry that exports a whole package always has this line, because nobody knows yet if there is a default. esbuild
 * drops it in TypeScript, where it could be a type. rolldown stops with an error, so ask it what the package exports.
 * A CommonJS package always has a default.
 */
async function dropMissingDefaults(context: PluginContext, styles: Styles, importer: string, code: string): Promise<string> {
  const missing = new Set<string>();
  await Promise.all([...code.matchAll(DEFAULT_EXPORT)].map(async ([statement, , specifier]) => {
    // rolldown leaves out the plugin that asks, and this is the only one
    const found = await context.resolve(specifier!, importer, { skipSelf: false });
    if (!found || found.external) return;
    const { inputFormat, exports } = await context.load({ id: found.id, moduleSideEffects: found.moduleSideEffects });
    if (styles.has(found.id) || inputFormat === "es" && !exports.includes("default")) missing.add(statement);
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

/** Bundle the CSS of every chunk. It gets the name of its chunk, as with esbuild. */
async function bundleStyles(output: readonly (OutputAsset | OutputChunk)[], styles: Styles) {
  const chunks = output.filter((file) => file.type === "chunk");
  const found = await Promise.all(chunks.map(async ({ fileName, moduleIds }) => ({ fileName, built: await styles.bundle(fileName.replace(/\.js$/u, ""), moduleIds) })));
  return found.filter((entry): entry is { fileName: string; built: BuildOutputType } => entry.built !== undefined);
}

/** Add the CSS of one chunk to the metafile. */
function addStyles({ inputs, outputs }: ESBUILD.Metafile, { fileName, built }: { fileName: string; built: BuildOutputType }): ESBUILD.Metafile {
  const { metafile } = built;
  const cssBundle = Object.keys(metafile!.outputs).find((path) => path.endsWith(".css"))!;
  return {
    inputs: { ...inputs, ...metafile!.inputs },
    outputs: { ...outputs, [fileName]: { ...outputs[fileName]!, cssBundle }, ...metafile!.outputs },
  };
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
/** `[EVAL] Use of direct eval...` and a picture of the code. The reply has the position apart, so keep the first line. */
function toMessage({ message, id, loc }: RolldownLog): ESBUILD.PartialMessage {
  const file = loc?.file ?? id;
  return {
    text: message.split("\n", 1)[0]!.replace(/^\[\w+\]\s*/u, ""),
    location: file && loc ? { file, line: loc.line, column: loc.column } : null,
  };
}

function toFailure(error: unknown, warnings: ESBUILD.PartialMessage[]): unknown {
  // rolldown collects all errors of a build in `errors`. An error that a plugin threw is in `cause`.
  const { errors } = error as { errors?: Error[] };
  if (!errors && !(error instanceof SourceError)) return error;

  const messages = (errors ?? [error as SourceError]).flatMap((entry): ESBUILD.PartialMessage[] => {
    const source = [entry, entry.cause].find((value) => value instanceof SourceError);
    if (source) return source.messages;
    const { id, loc } = entry as { id?: string; loc?: { file?: string; line: number; column: number } };
    const file = (loc?.file ?? id)?.replace(/^\0/, "");
    return [{ text: entry.message, location: file && loc ? { file, line: loc.line, column: loc.column } : null }];
  });
  return Object.assign(new Error(messages[0]?.text, { cause: error }), { errors: messages, warnings });
}
