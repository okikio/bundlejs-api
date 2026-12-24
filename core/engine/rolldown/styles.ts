/**
 * CSS for rolldown, which has no CSS bundler.
 *
 * This is the way of Vite. rolldown gets a small JavaScript module in place of each CSS file, and says which modules
 * are in the bundle and in which order. esbuild then bundles the CSS of those modules, with the same plugins.
 */
import type { ESBUILD } from "../../types.ts";
import type { BuildInputType, BuildOutputType, Engine } from "../engine.ts";
import type { Chain, ModuleType } from "../chain.ts";
import { SourceError } from "./error.ts";
import { encodeHex } from "@std/encoding/hex";

const NAMESPACE = "bundlejs-style";

interface StyleType {
  readonly module: ModuleType;
  readonly loader: "css" | "local-css";
  readonly contents: string | Uint8Array;
  /** Name for esbuild. In a CSS module it is also the first part of each class name, so it is short and unique. */
  readonly path: string;
}

/** The options that also change CSS. */
const SHARED = ["target", "platform", "external", "alias", "loader", "define", "legalComments", "sourcemap", "color", "logLevel"] as const;

export class Styles {
  readonly #styles = new Map<string, StyleType>();
  readonly #css: Engine | undefined;
  readonly #input: BuildInputType;
  readonly #chain: Chain;

  constructor(chain: Chain, input: BuildInputType, css: Engine | undefined) {
    this.#chain = chain;
    this.#input = input;
    this.#css = css;
  }

  has(id: string): boolean {
    return this.#styles.has(id);
  }

  /** Keep a CSS file for later, and return the JavaScript that stands in its place. */
  async add(id: string, module: ModuleType, loader: StyleType["loader"], contents: string | Uint8Array): Promise<string> {
    const path = loader === "css" ? id : `/c${await hash(id)}.css`;
    this.#styles.set(id, { module, loader, contents, path });
    if (loader === "css") return "export default {};";

    const { outputFiles } = await this.#build({ in: `${NAMESPACE}:names`, out: "names" }, { names: `import names from "${NAMESPACE}:${id}"; export default names;`, loader: "js" });
    return toNames(outputFiles.find(({ path }) => path.endsWith(".js"))!.text);
  }

  /** Bundle the CSS of one chunk. `ids` are its modules, in the order in which they run. */
  async bundle(name: string, ids: readonly string[]): Promise<BuildOutputType | undefined> {
    const used = ids.filter((id) => this.#styles.has(id));
    if (!used.length) return;
    const { minify, metafile } = this.#input;
    const built = await this.#build(
      { in: `${NAMESPACE}:list`, out: name },
      { names: used.map((id) => `@import ${JSON.stringify(`${NAMESPACE}:${id}`)};`).join("\n"), loader: "css" },
      // Short class names would not match the ones that JavaScript already has
      { metafile, minifySyntax: minify, minifyWhitespace: minify },
    );
    return metafile ? { ...built, metafile: this.#rename(built.metafile!) } : built;
  }

  async #build(entry: { in: string; out: string }, list: { names: string; loader: ESBUILD.Loader }, options: Partial<BuildInputType> = {}): Promise<BuildOutputType> {
    if (!this.#css) {
      throw new Error("rolldown has no CSS bundler. Give it one: `new Rolldown(rolldown, { css: new Esbuild() })`.");
    }
    const styles = this.#styles;
    const shared = Object.fromEntries(SHARED.map((key) => [key, this.#input[key]]));
    return await this.#css.build({
      ...shared, ...options,
      entryPoints: [entry], bundle: true, format: "esm", outdir: "/",
      plugins: [{
        name: NAMESPACE,
        setup: (build) => {
          build.onResolve({ filter: new RegExp(`^${NAMESPACE}:`) }, ({ path, kind }) => {
            const id = path.slice(NAMESPACE.length + 1);
            return { namespace: NAMESPACE, path: kind === "entry-point" ? "list" : styles.get(id)!.path, pluginData: id };
          });
          // Imports of a kept file resolve from the place where it came from
          build.onResolve({ filter: /.*/, namespace: NAMESPACE }, ({ path, kind, pluginData }) => {
            const { module } = styles.get(pluginData)!;
            return build.resolve(path, { kind, importer: module.path, namespace: module.namespace, resolveDir: module.resolveDir, pluginData: module.pluginData });
          });
          build.onLoad({ filter: /.*/, namespace: NAMESPACE }, ({ path, pluginData }) => {
            if (path === "list") return { contents: list.names, loader: list.loader };
            const { contents, loader } = styles.get(pluginData)!;
            return { contents, loader, pluginData };
          });
        },
      }, ...this.#input.plugins],
    }).catch((error: { errors?: ESBUILD.Message[] }) => {
      if (!error.errors) throw error;
      const files = new Map([...styles].map(([id, { path }]) => [`${NAMESPACE}:${path}`, id]));
      throw new SourceError(error.errors.map(({ text, location }) => ({
        text,
        location: location && { ...location, file: files.get(location.file) ?? location.file },
      })));
    });
  }

  /** Give the inputs their real names. */
  #rename({ inputs, outputs }: ESBUILD.Metafile): ESBUILD.Metafile {
    const names = new Map([...this.#styles].map(([id, { path }]) => [`${NAMESPACE}:${path}`, id]));
    const list = `${NAMESPACE}:list`;
    const rename = <Value>(record: Record<string, Value>) =>
      Object.fromEntries(Object.entries(record).filter(([path]) => path !== list).map(([path, value]) => [names.get(path) ?? path, value]));
    return {
      inputs: Object.fromEntries(Object.entries(rename(inputs)).map(([path, input]) => [path, { ...input, imports: input.imports.map((found) => ({ ...found, path: names.get(found.path) ?? found.path })) }])),
      outputs: Object.fromEntries(Object.entries(outputs).map(([path, output]) => {
        const { entryPoint: _, ...rest } = output;
        return [path, { ...rest, inputs: rename(output.inputs) }];
      })),
    };
  }
}

/** One line of the object that esbuild writes for a CSS module: `  btn: "c1a2b3_btn",` */
const NAME = /^\s+(?:(?<name>[\w$]+)|(?<quoted>"(?:[^"\\]|\\.)*")): (?<value>"(?:[^"\\]|\\.)*"),?$/gmu;

/**
 * Turn that object into a module that also has named exports: `import { btn } from "./a.module.css"`.
 *
 * A name that is a word of JavaScript, such as `default` or `delete`, is only in the object, but still valid there.
 */
function toNames(code: string): string {
  const names = Array.from(code.matchAll(NAME), ({ groups }) => ({ key: groups!.quoted ?? JSON.stringify(groups!.name), value: groups!.value! }));
  const exported = names.flatMap(({ key }, index) => /^"[\p{ID_Start}$_][\p{ID_Continue}$]*"$/u.test(key) && key !== '"default"' ? [`n${index} as ${key.slice(1, -1)}`] : []);
  return [
    ...names.map(({ value }, index) => `const n${index} = ${value};`),
    `export { ${exported.join(", ")} };`,
    `export default { ${names.map(({ key }, index) => `${key}: n${index}`).join(", ")} };`,
  ].join("\n");
}

async function hash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return encodeHex(new Uint8Array(digest, 0, 4));
}
