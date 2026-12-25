/**
 * Import a file as the type that the import names, and not as its extension says.
 *
 * The type is an import attribute, or a query as in Vite:
 *
 * ```ts
 * import text from "./readme.md" with { type: "text" };
 * import photo from "./photo.png" with { type: "bytes" };
 * import theme from "./theme.css" with { type: "css" };   // CSSStyleSheet
 * import source engine from "./engine.wasm";              // WebAssembly.Module
 * import { add } from "./math.wasm";                      // the exports of the running module
 * import code from "./worker.ts?raw";
 * ```
 */
import type { Context } from "../context/context.ts";
import type { Engine, Plugin } from "../engine/engine.ts";
import type { ESBUILD, LocalState } from "../types.ts";
import { fromContext } from "../context/context.ts";
import { encodeHex } from "@std/encoding/hex";
import { basename, extname } from "@bundle/utils/path";
import { isData, toJson } from "../utils/data.ts";
import { getFile } from "../utils/filesystem.ts";
import { readWasm } from "../utils/wasm.ts";
import { determineExtension, HTTP_NAMESPACE } from "./http.ts";

/** Each type is a namespace, so one file can be imported as two types. */
export const TYPE_NAMESPACE = "type-";

/** Import attributes, by the value of `type`. */
const ATTRIBUTES: Readonly<Record<string, string>> = {
  json: "json", text: "text", bytes: "bytes", css: "stylesheet",
  // Bun: a URL for the file
  file: "url",
  // Deno and Cloudflare
  wasm: "module", webassembly: "module",
};

/** Queries of Vite and of Cloudflare. The last two come from {@link rewriteImports}. */
const QUERIES: Readonly<Record<string, string>> = {
  raw: "text", url: "url", inline: "inline", init: "init", module: "module", instance: "instance",
};
const QUERY = /\?(?<query>raw|url|inline|init|module|instance)$/u;

/** The bytes of a WASM file, for the code that this plugin writes. */
const BYTES = "bundlejs:bytes";
const MODULE = "bundlejs:module";
/** A file next to the output. */
const FILE = "bundlejs:file:";

export interface ModulePluginOptions {
  /** Bundles CSS for `type: "css"` and `?inline`. */
  readonly engine: Engine;
  /** The plugins of the build, also this one. A function, because the list does not exist yet. */
  readonly plugins: () => Plugin[];
}

export function ModulePlugin<T>(StateContext: Context<LocalState<T>>, { engine, plugins }: ModulePluginOptions): Plugin {
  const { esbuild, runtime } = fromContext("config", StateContext)!;

  /** Cloudflare compiles WASM only when it deploys, so the file cannot be inside the JavaScript. */
  async function emit(path: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
    const hash = encodeHex(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 8);
    const name = `${basename(path, ".wasm").replace(/[^\w.-]/gu, "_")}-${hash}.wasm`;
    const assets = fromContext("assets", StateContext)!;
    if (!assets.some((asset) => asset.path === `/${name}`)) {
      assets.push({ path: `/${name}`, contents: bytes, hash, get text() { return new TextDecoder().decode(bytes); } });
    }
    return `./${name}`;
  }

  async function read({ path, pluginData }: ESBUILD.OnLoadArgs): Promise<Uint8Array<ArrayBuffer>> {
    const found = pluginData.from === HTTP_NAMESPACE
      ? (await determineExtension(path, { headersOnly: false, StateContext })).content
      : await getFile(fromContext("filesystem", StateContext)!, path, "buffer");
    if (!found) throw new Error(`${path} does not exist.`);
    return found as Uint8Array<ArrayBuffer>;
  }

  /** Bundle one CSS file as text, with its imports. */
  async function bundleCss({ path, pluginData }: ESBUILD.OnLoadArgs): Promise<string> {
    const { outputFiles } = await (engine.css ?? engine).build({
      entryPoints: [{ in: "bundlejs:css", out: "style" }],
      bundle: true, outdir: "/", logLevel: "silent",
      minify: esbuild?.minify, target: esbuild?.target, external: esbuild?.external,
      plugins: [{
        name: "css-entry",
        setup(build) {
          build.onResolve({ filter: /^bundlejs:css$/ }, () => ({ path, namespace: pluginData.from, pluginData: pluginData.own }));
        },
      }, ...plugins()],
    });
    return outputFiles.find(({ path }) => path.endsWith(".css"))?.text ?? "";
  }

  return {
    name: "module",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async ({ path, kind, importer, namespace, resolveDir, pluginData, with: attributes }) => {
        if (path.startsWith(FILE)) return { path: path.slice(FILE.length), external: true };
        if (path === BYTES) return { path: importer, namespace: `${TYPE_NAMESPACE}bytes`, pluginData };
        if (path === MODULE) return { path: importer, namespace: `${TYPE_NAMESPACE}module`, pluginData };
        if (kind === "entry-point" || kind === "url-token" || kind === "import-rule") return;
        // Imports of a WASM file start at the file itself
        if (namespace.startsWith(TYPE_NAMESPACE)) {
          return await build.resolve(path, { kind, importer, namespace: pluginData.from, resolveDir, pluginData: pluginData.own });
        }

        // The query of a URL belongs to the server
        const query = /^https?:/iu.test(path) ? undefined : QUERY.exec(path)?.groups?.query;
        const named = attributes?.type ?? "";
        const type = query ? QUERIES[query]! : isData(named) ? named : ATTRIBUTES[named];
        if (!type) return;

        const found = await build.resolve(query ? path.replace(QUERY, "") : path, { kind, importer, namespace, resolveDir, pluginData });
        if (found.external || found.errors.length) return found;
        // `?inline` is text for CSS, and a data URL for every other file
        const actual = type === "inline" && extname(found.path) !== ".css" ? "url" : type;
        return {
          path: found.path,
          namespace: TYPE_NAMESPACE + actual,
          pluginData: { from: found.namespace, own: found.pluginData },
          sideEffects: actual === "instance",
        };
      });

      const load = (type: string, run: (args: ESBUILD.OnLoadArgs) => Promise<ESBUILD.OnLoadResult>) =>
        build.onLoad({ filter: /.*/, namespace: TYPE_NAMESPACE + type }, async (args) => ({ pluginData: args.pluginData, ...await run(args) }));

      load("json", async (args) => ({ contents: await read(args), loader: "json" }));
      load("text", async (args) => ({ contents: await read(args), loader: "text" }));
      load("bytes", async (args) => ({ contents: await read(args), loader: "binary" }));
      load("url", async (args) => ({ contents: await read(args), loader: "dataurl" }));
      for (const type of ["yaml", "yml", "toml", "jsonc", "json5"]) {
        load(type, async (args) => ({ contents: toJson(type, new TextDecoder().decode(await read(args))), loader: "json" }));
      }

      load("inline", async (args) => ({ contents: await bundleCss(args), loader: "text" }));
      load("stylesheet", async (args) => ({
        contents: `const sheet = new CSSStyleSheet();\nsheet.replaceSync(${JSON.stringify(await bundleCss(args))});\nexport default sheet;`,
        loader: "js",
      }));

      // Only an ES module can wait at the top. Compiling at once is slower to start, but gives the same result.
      const isAsync = (esbuild?.format ?? "esm") === "esm";
      load("module", async (args) => {
        const bytes = await read(args);
        readWasm(bytes);
        if (runtime === "workerd") return { contents: `export { default } from "${FILE}${await emit(args.path, bytes)}";`, loader: "js" };
        return {
          contents: `import bytes from "${BYTES}";\nexport default ${isAsync ? "await WebAssembly.compile(bytes)" : "new WebAssembly.Module(bytes)"};`,
          loader: "js",
        };
      });
      load("init", () => Promise.resolve({
        contents: `import module from "${MODULE}";\nexport default (imports) => WebAssembly.instantiate(module, imports);`,
        loader: "js",
      }));
      load("instance", async (args) => {
        const { imports, exports } = readWasm(await read(args));
        const instance = isAsync ? "await WebAssembly.instantiate" : "new WebAssembly.Instance";
        return {
          contents: [
            `import module from "${MODULE}";`,
            ...imports.map((name, index) => `import * as from${index} from ${JSON.stringify(name)};`),
            `const { exports } = ${instance}(module, { ${imports.map((name, index) => `${JSON.stringify(name)}: from${index}`).join(", ")} });`,
            ...exports.map((name, index) => `const value${index} = exports[${JSON.stringify(name)}];`),
            `export { ${exports.map((name, index) => `value${index} as ${JSON.stringify(name)}`).join(", ")} };`,
          ].join("\n"),
          loader: "js",
        };
      });
    },
  };
}
