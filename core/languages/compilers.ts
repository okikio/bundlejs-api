import type { FetchCache } from "@bundle/utils/fetch-and-cache";
import type { StartedType, Starter } from "./start.ts";
import type { Engine } from "../engine/engine.ts";
import type { CompileInputType, CompileOutputType } from "./language.ts";
import { build, type BuildHost } from "../build.ts";
import { setFile, useFileSystem } from "../utils/filesystem.ts";
import { inProcess } from "./start.ts";

/** The files of one build. */
export type FilesType = Awaited<NonNullable<BuildHost["files"]>>;

export interface Compilers {
  /** Run the module in `program`. The first call downloads and bundles its packages. */
  compile(program: string, input: CompileInputType): Promise<CompileOutputType>;
  /**
   * Start a compiler that a project brings. `files` has its code, and `installed` the versions of its packages.
   *
   * It is absent when the host does not allow this.
   */
  open?(program: string, project: { readonly files: FilesType; readonly installed?: Readonly<Record<string, string>> }): Promise<StartedType>;
}

/** For a server that does not want to run compilers. Files in these languages then fail with this message. */
export const noCompilers: Compilers = {
  compile: (_program, { path }) => Promise.reject(new Error(`This server has no compiler for ${path}.`)),
};

export interface CompilersOptions {
  /** Bundles the compilers. */
  readonly engine: Engine;
  readonly cache?: FetchCache;
  /** Where compilers run. By default in this process, which is only safe for your own projects. */
  readonly starter?: Starter;
  /**
   * Also run the compilers that a project brings. That is code from the author of the project.
   *
   * By default only a starter that keeps it apart from the server does this.
   */
  readonly project?: boolean;
}

/**
 * Sass replaces `globalThis.process`, and Astro puts its compiler there. So each compiler gets an object of its own, which
 * reads the real globals and keeps what the compiler writes. Sass also asks for the address of the page.
 *
 * It hides the host, because a package that finds `process` or `Deno` tries to read files.
 */
const SCOPE = "bundlejsScope";
const PRELUDE = `const ${SCOPE} = new Proxy({ location: { href: "file:///" }, process: undefined, Deno: undefined, Bun: undefined }, {
  get: (own, name) => {
    if (name in own) return own[name];
    const value = globalThis[name];
    // A function such as \`setTimeout\` only accepts the real global object as \`this\`
    return typeof value === "function" && /^[a-z]/.test(String(name)) ? value.bind(globalThis) : value;
  },
  has: (own, name) => name in own || name in globalThis,
});
const bundlejsResolve = (name) => { throw Object.assign(new Error("Cannot find module '" + name + "'"), { code: "MODULE_NOT_FOUND" }); };`;

/** Some packages stop if they cannot read a version of Node, or their own folder. It only has to be a new version. */
const NODE = `"v22.12.0"`;

/** The WASM of Astro needs these two in one version, and the package that imports them names no version. */
const VERSIONS = { "@emnapi/core": "@emnapi/core@2.0.0-beta.3", "@emnapi/runtime": "@emnapi/runtime@2.0.0-beta.3" };

/**
 * Compilers for languages that no engine reads, such as Svelte and Sass.
 *
 * bundlejs bundles each compiler with itself, so the host needs no packages for them, and each project gets the version
 * that it uses. Share one between builds, because a compiler takes some seconds to start.
 */
export function createCompilers({ engine, cache, starter = inProcess, project = starter.isolated }: CompilersOptions): Compilers {
  const started = new Map<string, Promise<StartedType>>();

  const open: NonNullable<Compilers["open"]> = async (program, { files, installed }) => {
    // A compiler can have a file that it would compile itself, and waiting for itself would never end
    const others: Compilers = { compile: async (name, input) => name === program ? { code: input.code } : await compile(name, input) };
    // Two compilers of one project can start at the same time, in the same files
    const entry = `/bundlejs-compiler-${crypto.randomUUID()}.ts`;
    await setFile(files, entry, program);
    await using built = await build({
      entryPoints: [entry], installed, cdn: "npm", runtime: "neutral", polyfill: true, alias: VERSIONS,
      esbuild: { minify: true, logLevel: "silent", define: { globalThis: SCOPE, global: SCOPE, "require.resolve": "bundlejsResolve", "process.versions.node": NODE.replace("v", ""), "process.version": NODE, __dirname: `"/"`, __filename: `"/compiler.js"` }, banner: { js: PRELUDE } },
    }, { engine, files, compilers: others, ...cache ? { cache } : {} });
    return await starter.start(built.contents.find(({ path }) => path.endsWith(".js"))!.text);
  };

  async function compile(program: string, input: CompileInputType): Promise<CompileOutputType> {
    let compiler = started.get(program);
    if (!compiler) {
      started.set(program, compiler = useFileSystem().then((files) => open(program, { files })));
      // A download can fail once, so the next build tries again
      compiler.catch(() => started.delete(program));
    }
    return await (await compiler).compile(input);
  }

  return { compile, ...project ? { open } : {} };
}
