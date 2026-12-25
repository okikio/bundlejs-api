import type { ESBUILD } from "../../types.ts";
import type { BuildInputType, BuildOutputType, Engine } from "../engine.ts";

import * as bundled from "esbuild-wasm";
import { greaterOrEqual, parse } from "@bundle/utils/semver";
import { INIT_COMPLETE, INIT_ERROR, INIT_START, dispatchEvent } from "../../configs/events.ts";

/** The parts of the `esbuild-wasm` package that the engine needs. */
export type EsbuildModule = Pick<typeof bundled, "version" | "initialize" | "build" | "context" | "transform" | "formatMessages" | "analyzeMetafile" | "stop">;

export interface EsbuildOptions {
  /** Another version of the `esbuild-wasm` package. It needs the `wasm` of the same version. */
  module?: EsbuildModule;

  /**
   * The esbuild binary. Pass a compiled module on hosts that cannot compile
   * WASM, such as Cloudflare Workers. By default the copy inside this package
   * is decoded and compiled when the first build starts.
   */
  wasm?: WebAssembly.Module;

  /**
   * Run esbuild in a Web Worker, so that a build does not block the page.
   *
   * @default true where the host has classic Web Workers. Deno only has module workers.
   */
  worker?: boolean;
}

/** esbuild does not know this year yet. It has new functions, but no new syntax. */
const YEAR = "es2026";
/** An older version refuses the name `from-base64`, and does not use the function. */
const BASE64 = parse("0.27.0");

/** The names of the shared input that esbuild does not know. */
function toEsbuild({ globals, ...input }: BuildInputType, version: string) {
  return { ...input, ...toSyntax(input, version), ...globals ? { inject: [...input.inject ?? [], ...Object.values(globals)] } : {}, write: false } as const;
}

/**
 * Choose syntax that runtimes can run.
 *
 * No runtime has decorators, and with the target `esnext` esbuild would leave them in the output. It would also use
 * `Uint8Array.fromBase64`, which Node 24 does not have.
 */
function toSyntax({ target, supported }: Pick<BuildInputType, "target" | "supported">, version: string): Pick<BuildInputType, "target" | "supported"> {
  const known = (name: string) => name === YEAR ? "esnext" : name;
  return {
    target: Array.isArray(target) ? target.map(known) : target && known(target),
    supported: { decorators: false, ...greaterOrEqual(parse(version), BASE64) ? { "from-base64": false } : {}, ...supported },
  };
}

/**
 * esbuild as an {@link Engine}.
 *
 * It starts with the first build, and builds that arrive during the start wait
 * for it. After disposal, the next build starts it again.
 *
 * esbuild keeps one service per copy of its package, whatever the number of
 * `Esbuild` objects. Create one per version and share it: a second one fails to
 * start while the first one runs.
 *
 * @example
 * ```ts
 * await using engine = new Esbuild();
 * await using result = await build({ entryPoints: ["/index.ts"] }, { engine, files });
 * ```
 */
export class Esbuild implements Engine {
  readonly name = "esbuild";
  readonly version: string;
  readonly #esbuild: EsbuildModule;
  readonly #options: EsbuildOptions;
  /** Set as soon as a start begins, so that later callers join it. */
  #started?: Promise<void>;

  constructor(options: EsbuildOptions = {}) {
    if (options.module && !options.wasm) throw new TypeError("Another version of esbuild needs its own `wasm`.");
    this.#options = options;
    this.#esbuild = options.module ?? bundled;
    this.version = this.#esbuild.version;
  }

  /** Start esbuild before the first build, for example while a server warms up. */
  start(): Promise<void> {
    return this.#started ??= this.#initialize().catch((error) => {
      // Let the next build try again. The cause can be temporary, such as low memory.
      this.#started = undefined;
      dispatchEvent(INIT_ERROR, error);
      throw error;
    });
  }

  async build(input: BuildInputType): Promise<BuildOutputType> {
    await this.start();
    const names = Object.keys(input.globals ?? {});
    const run = (used: string[]) =>
      this.#esbuild.build(toEsbuild({ ...input, globals: Object.fromEntries(used.map((name) => [name, input.globals![name]!])) }, this.version));

    // esbuild loads the module of each global before it knows whether the code uses it. So build without them first, and
    // again with the names that are in the output. A name can be there for another reason. That only costs a download.
    let used: string[] = [];
    while (true) {
      const built = await run(used);
      const found = names.filter((name) => used.includes(name) || built.outputFiles.some(({ path, text }) => path.endsWith(".js") && new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, "u").test(text.replace(input.banner?.js ?? "", ""))));
      if (found.length === used.length) return built;
      used = found;
    }
  }

  /** Create a build that can run again after its files change. Other engines do not have this. */
  async context(input: BuildInputType): Promise<ESBUILD.BuildContext> {
    await this.start();
    return await this.#esbuild.context(toEsbuild(input, this.version)) as ESBUILD.BuildContext;
  }

  /** Transform one file without a bundle. Other engines do not have this. */
  async transform(source: string | Uint8Array, options: ESBUILD.TransformOptions): Promise<ESBUILD.TransformResult> {
    await this.start();
    return await this.#esbuild.transform(source, options);
  }

  async format(messages: ESBUILD.PartialMessage[], options: ESBUILD.FormatMessagesOptions): Promise<string[]> {
    await this.start();
    return await this.#esbuild.formatMessages(messages, options);
  }

  async analyze(metafile: ESBUILD.Metafile, options?: ESBUILD.AnalyzeMetafileOptions): Promise<string> {
    await this.start();
    return await this.#esbuild.analyzeMetafile(metafile, options);
  }

  /** Stop esbuild and free its memory. Builds that still run fail. */
  async [Symbol.asyncDispose](): Promise<void> {
    const started = this.#started;
    // esbuild cannot stop a service that is still starting.
    await started?.catch(() => {});
    // Another caller may have stopped it, and may have started it again.
    if (!started || this.#started !== started) return;

    this.#started = undefined;
    await this.#esbuild.stop();
  }

  async #initialize(): Promise<void> {
    dispatchEvent(INIT_START);
    const worker = this.#options.worker ?? ("Worker" in globalThis && !("Deno" in globalThis));
    await this.#esbuild.initialize({ wasmModule: this.#options.wasm ?? await compile(), worker });
    dispatchEvent(INIT_COMPLETE);
  }
}

/** Compile the binary that ships with this package. Loaded on demand, because it is large. */
async function compile(): Promise<WebAssembly.Module> {
  const { default: source } = await import("@bundle/core/wasm");
  return await WebAssembly.compile(await source() as BufferSource);
}
