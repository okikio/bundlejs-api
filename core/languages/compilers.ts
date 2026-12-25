import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { Engine } from "../engine/engine.ts";
import type { CompileInputType, CompileOutputType } from "./language.ts";
import { build } from "../build.ts";
import { setFile, useFileSystem } from "../utils/filesystem.ts";

/** A compiler that is ready to run. */
export type CompileType = (input: CompileInputType) => CompileOutputType | Promise<CompileOutputType>;

export interface Compilers {
  /** Run the module in `program`. The first call downloads and bundles its packages. */
  compile(program: string, input: CompileInputType): Promise<CompileOutputType>;
}

/** For a server that does not want to run compilers. Files in these languages then fail with this message. */
export const noCompilers: Compilers = {
  compile: (_program, { path }) => Promise.reject(new Error(`This server has no compiler for ${path}.`)),
};

export interface CompilersOptions {
  /** Bundles the compilers. */
  readonly engine: Engine;
  readonly cache?: FetchCache;
  /**
   * Start one bundled compiler. It is one ES module without imports, which exports the function as `default`.
   *
   * The code comes from npm. A server should start it where it has no access to the rest of the server, such as a Worker
   * without permissions, or a Dynamic Worker on Cloudflare. By default it runs in this process.
   */
  readonly start?: (code: string) => Promise<CompileType>;
}

/**
 * Sass replaces `globalThis.process`, and Astro puts its compiler there. So each compiler gets an object of its own, which
 * reads the real globals and keeps what the compiler writes. Sass also asks for the address of the page.
 */
const SCOPE = "bundlejsScope";
const PRELUDE = `const ${SCOPE} = new Proxy({ location: { href: "file:///" } }, {
  get: (own, name) => {
    if (name in own) return own[name];
    const value = globalThis[name];
    // A function such as \`setTimeout\` only accepts the real global object as \`this\`
    return typeof value === "function" && /^[a-z]/.test(String(name)) ? value.bind(globalThis) : value;
  },
  has: (own, name) => name in own || name in globalThis,
});`;

/** The WASM of Astro needs these two in one version, and the package that imports them names no version. */
const VERSIONS = { "@emnapi/core": "@emnapi/core@2.0.0-beta.3", "@emnapi/runtime": "@emnapi/runtime@2.0.0-beta.3" };

/** Works in Deno, Node, Bun and browsers. Cloudflare Workers cannot import code. */
async function startHere(code: string): Promise<CompileType> {
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  try {
    return (await import(url)).default;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Compilers for languages that no engine reads, such as Svelte and Sass.
 *
 * bundlejs bundles each compiler with itself, so the host needs no packages for them, and each project gets the version
 * that it uses. Share one between builds, because a compiler takes some seconds to start.
 */
export function createCompilers({ engine, cache, start = startHere }: CompilersOptions): Compilers {
  const started = new Map<string, Promise<CompileType>>();

  async function open(program: string): Promise<CompileType> {
    const files = await useFileSystem();
    await setFile(files, "/index.ts", program);
    await using built = await build({
      entryPoints: ["/index.ts"], cdn: "npm", runtime: "neutral", polyfill: true, alias: VERSIONS,
      esbuild: { minify: true, logLevel: "silent", define: { globalThis: SCOPE, global: SCOPE }, banner: { js: PRELUDE } },
    }, { engine, files, ...cache ? { cache } : {} });
    return await start(built.contents.find(({ path }) => path.endsWith(".js"))!.text);
  }

  return {
    async compile(program, input) {
      let compiler = started.get(program);
      if (!compiler) {
        started.set(program, compiler = open(program));
        // A download can fail once, so the next build tries again
        compiler.catch(() => started.delete(program));
      }
      return await (await compiler)(input);
    },
  };
}
