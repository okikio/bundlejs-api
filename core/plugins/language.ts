/** Compile the files that no engine reads: Solid, Svelte, Vue, Astro, MDX, Sass, Less and Tailwind. */
import type { Context } from "../context/context.ts";
import type { Plugin, PluginBuild } from "../engine/engine.ts";
import type { Compilers, FilesType } from "../languages/compilers.ts";
import type { StartedType } from "../languages/start.ts";
import type { CompileInputType, CompileOutputType, FileType, Language, ProjectType, TaskType } from "../languages/language.ts";
import type { ESBUILD, LocalState } from "../types.ts";
import { fromContext } from "../context/context.ts";
import { flow } from "../languages/flow.ts";
import { astro } from "../languages/astro.ts";
import { reactCompiler, vueJsx } from "../languages/jsx.ts";
import { mdx } from "../languages/mdx.ts";
import { type ProjectCompilerType, toFilter, toProgram } from "../languages/project.ts";
import { solid } from "../languages/solid.ts";
import { styles } from "../languages/styles.ts";
import { svelte } from "../languages/svelte.ts";
import { vue } from "../languages/vue.ts";
import { getFile } from "../utils/filesystem.ts";
import { RUNTIMES } from "../utils/runtimes.ts";
import { determineExtension, HTTP_NAMESPACE } from "./http.ts";

/** Each language that needs a compiler. The first one that knows a file compiles it. The types of Flow go away before all others. */
const LANGUAGES: readonly Language[] = [flow, svelte, vue, astro, mdx, styles, solid, vueJsx, reactCompiler];

/** The CSS inside a component. */
const STYLE = "language-style";
const STYLE_IMPORT = "bundlejs:style";
/** A file that an imported style names. The compiler puts all styles in one, so the name needs its old place. */
const URL_PREFIX = "bundlejs:url/";
/** `url("a.png")`, without a variable, a scheme or a full path. */
const RELATIVE_URL = /\burl\(\s*(["']?)(?<path>(?![a-z][\w+.-]*:|[/#$@])[^"')$@{}]+?)\1\s*\)/giu;

/** `<style lang="scss">` in Svelte, Vue and Astro. */
const BLOCK = /<style(?<before>[^>]*?)\slang=["'](?<lang>scss|sass|less)["'](?<after>[^>]*)>(?<code>[\s\S]*?)<\/style>/gu;

type PlaceType = Pick<ESBUILD.OnLoadArgs, "path" | "namespace" | "pluginData">;
type LoadedType = Pick<ESBUILD.OnLoadResult, "contents" | "loader" | "warnings" | "pluginData">;

export interface LanguagesType {
  /** Gives the CSS of a component to the engine. */
  readonly plugin: Plugin;
  /** Compile a file, or return nothing if an engine can read it. */
  load(build: PluginBuild, place: PlaceType, contents: string | Uint8Array, loader: ESBUILD.Loader): Promise<LoadedType | undefined>;
}

/** Sass leaves an import of a URL in the CSS, so a URL gets the form of a path. */
const toKey = (path: string) => path.replace(/^(https?):\/\//u, "/$1/");

const toFolder = (path: string) => path.replace(/\/[^/]*$/u, "") || "/";

/** A compiler that does not build rejects with a list of messages. */
const toText = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === "object" && error !== null && "messages" in error ? [error.messages].flat().join("\n") : String(error);

const decode = (contents: string | Uint8Array) => typeof contents === "string" ? contents : new TextDecoder().decode(contents);

export function createLanguages<T>(StateContext: Context<LocalState<T>>, compilers: () => Compilers, languages: readonly Language[] = LANGUAGES): LanguagesType {
  const { runtime = "browser", installed = {}, esbuild, reactCompiler, compilers: own = [] } = fromContext("config", StateContext)!;
  const { platform, runtime: name } = RUNTIMES[runtime].resolve;
  const project: ProjectType = {
    server: platform === "node" || name === "workerd" || name === "edge-light",
    jsxImportSource: esbuild?.jsxImportSource,
    reactCompiler,
    sourcemap: Boolean(esbuild?.sourcemap),
    version: (name) => installed[name] ?? "latest",
  };
  const find = (file: FileType): TaskType | undefined => {
    for (const language of languages) {
      const task = language.match(file, project);
      if (task) return task;
    }
  };

  const filters = own.map((compiler) => [toFilter(compiler.files), compiler] as const);
  const opened = new Map<string, Promise<StartedType>>();

  /** Start a compiler of the project once for this build, and stop it with the build. */
  function open(program: string): Promise<StartedType> {
    let compiler = opened.get(program);
    if (!compiler) {
      const start = compilers().open;
      if (!start) throw new Error("This server does not run the compilers of a project.");
      opened.set(program, compiler = start(program, { files: fromContext("filesystem", StateContext)! as FilesType, installed }));
      const closing = compiler;
      fromContext("scope", StateContext)!.defer(async () => void await closing.then((it) => it[Symbol.asyncDispose](), () => {}));
    }
    return compiler;
  }

  /** Run the compilers of the project on a file. The next one gets the result of the one before. */
  async function runOwn(path: string, code: string, matching: readonly ProjectCompilerType[]): Promise<CompileOutputType> {
    let result: CompileOutputType = { code };
    for (const compiler of matching) {
      const files = await listFiles();
      const { compile } = await open(toProgram(compiler, Object.keys(files).sort()));
      const output = await compile({ path, code: result.code, files, options: (compiler.options ?? {}) as CompileInputType["options"] });
      if (typeof output?.code !== "string") throw new Error(`${compiler.use} returned no code.`);
      result = {
        code: output.code,
        css: [result.css, output.css].filter(Boolean).join("\n"),
        loader: compiler.loader ?? output.loader ?? result.loader,
        warnings: [...result.warnings ?? [], ...output.warnings ?? []],
      };
    }
    return result;
  }

  /** Where each file with a {@link URL_PREFIX} was. */
  const places: PlaceType[] = [];

  async function read(path: string, namespace: string): Promise<string | undefined> {
    const contents = namespace === HTTP_NAMESPACE
      ? (await determineExtension(path, { headersOnly: false, StateContext })).content
      : await getFile(fromContext("filesystem", StateContext)!, path, "buffer") as Uint8Array | null;
    return contents ? decode(contents) : undefined;
  }

  /**
   * Read the files that a style imports, and the files that those import.
   *
   * A compiler asks for a file by the text of its import, but the same text means another file in another folder. So the
   * code gets the full path of each file in place of the text.
   */
  async function collect(build: PluginBuild, place: PlaceType, code: string, { imports }: TaskType, files: Record<string, string>): Promise<string> {
    if (!imports) return code;
    const names = new Map<string, string>();
    await Promise.all([...code.matchAll(imports.pattern)].map(async ({ groups }) => {
      const specifier = groups!.specifier!;
      if (names.has(specifier)) return;
      const candidates = imports.candidates(specifier);
      // All the files next to this one first. `@import "mixins"` must not find the npm package `mixins`.
      const attempts = /^[./]/u.test(specifier) ? candidates : [...candidates.map((name) => `./${name}`), ...candidates.map((name) => name.replace(/^~/u, ""))];
      for (const candidate of attempts) {
        const found = await locate(build, place, candidate);
        if (!found) continue;
        const key = toKey(found.path);
        names.set(specifier, key);
        // Two files can import each other's variables, so keep the place before its own imports are ready
        if (key in files) return;
        files[key] = "";
        const index = places.push(found) - 1;
        const code = found.code.replace(RELATIVE_URL, (...parts) => `url("${URL_PREFIX}${index}/${(parts.at(-1) as { path: string }).path}")`);
        files[key] = await collect(build, found, code, { imports } as TaskType, files);
        return;
      }
    }));
    return code.replace(imports.pattern, (statement, ...rest) => {
      const { specifier } = rest.at(-1) as { specifier: string };
      const path = names.get(specifier);
      if (!path) return statement;
      // `@use "colors"` names its values after the file, so say the name before the path hides it
      const isUse = statement.startsWith("@use");
      const after = isUse && !/^\s+as\b/u.test(code.slice((rest.at(-3) as number) + statement.length));
      const namespace = specifier.replace(/^.*[/:]/u, "").replace(/^_|\.\w+$/gu, "");
      return statement.replace(specifier, path) + (after ? ` as ${namespace}` : "");
    });
  }

  async function locate(build: PluginBuild, { path, namespace, pluginData }: PlaceType, specifier: string): Promise<PlaceType & { code: string } | undefined> {
    const found = await build.resolve(specifier, { kind: "import-statement", importer: path, namespace, resolveDir: toFolder(path), pluginData }).catch(() => undefined);
    if (!found || found.errors.length || found.external) return;
    const code = await read(found.path, found.namespace).catch(() => undefined);
    if (code === undefined) return;
    const isWeb = found.namespace === HTTP_NAMESPACE;
    return { path: found.path, namespace: found.namespace, pluginData: { ...found.pluginData, ...isWeb ? { url: found.path } : {} }, code };
  }

  /** The text files of the project, without the ones from packages. */
  async function listFiles(): Promise<Record<string, string>> {
    const files = fromContext("filesystem", StateContext)!;
    const paths = [...(await files.files()).keys()].filter((path) => !path.includes("__tarballs__") && !/\/bundlejs-compiler-/u.test(path));
    const texts = await Promise.all(paths.map(async (path) => [path, await getFile(files, path, "string") as string | null] as const));
    return Object.fromEntries(texts.filter((entry): entry is [string, string] => entry[1] !== null && !entry[1].includes("\0")));
  }

  /** Words of the project that can be names of Tailwind. It ignores the ones that it does not know. */
  async function listCandidates(): Promise<string[]> {
    const texts = Object.entries(await listFiles()).filter(([path]) => /\.(?:[cm]?[jt]sx?|vue|svelte|astro|mdx?|html)$/u.test(path));
    return [...new Set(texts.flatMap(([, text]) => text.match(/[^\s"'`<>{}=;]+/gu) ?? []))];
  }

  async function run(build: PluginBuild, place: PlaceType, code: string, task: TaskType) {
    const files: Record<string, string> = {};
    const input = await collect(build, place, code, task, files);
    const options = place.path.endsWith(".css") ? { ...task.options, candidates: await listCandidates() } : task.options;
    const { compile } = task.project ? await open(task.program) : { compile: (input: CompileInputType) => compilers().compile(task.program, input) };
    return await compile({ path: place.path, code: input, options, files });
  }

  /** Compile the style blocks first, because the compiler of the component only knows CSS. */
  async function toCss(build: PluginBuild, place: PlaceType, code: string): Promise<string> {
    const blocks = await Promise.all([...code.matchAll(BLOCK)].map(async ({ groups }) => {
      const { lang, code } = groups as { lang: string; code: string };
      const path = `${place.path}.${lang}`;
      return (await run(build, { ...place, path }, code, styles.match({ path, code, loader: "css" }, project)!)).code;
    }));
    return code.replace(BLOCK, (...found) => {
      const { before, after } = found.at(-1) as { before: string; after: string };
      return `<style${before}${after}>${blocks.shift()}</style>`;
    });
  }

  async function compile(build: PluginBuild, place: PlaceType, contents: string | Uint8Array, loader: ESBUILD.Loader): Promise<CompileOutputType | undefined> {
    // Not the files of packages, and not the program of the compiler itself
    const matching = place.pluginData?.manifest || !place.path.startsWith("/") ? [] : filters.filter(([filter]) => filter.test(place.path)).map(([, compiler]) => compiler);
    let code = decode(contents);
    const first = matching.length ? await runOwn(place.path, code, matching) : undefined;
    if (first?.loader) return first;
    if (first) code = first.code;

    const task = find({ path: place.path, code, loader });
    if (!task) return first;
    const isComponent = /\.(?:svelte|vue|astro)$/u.test(place.path.replace(/[?#].*$/u, ""));
    const output = await run(build, place, isComponent ? await toCss(build, place, code) : code, task);
    return {
      code: output.code,
      css: [first?.css, output.css].filter(Boolean).join("\n"),
      loader: output.loader ?? task.loader,
      warnings: [...first?.warnings ?? [], ...output.warnings ?? []],
    };
  }

  return {
    plugin: createStylePlugin(places),
    async load(build, place, contents, loader) {
      const output = await compile(build, place, contents, loader).catch((error) => {
        throw new Error(`${place.path}: ${toText(error)}`, { cause: error });
      });
      if (!output) return;
      return {
        contents: output.css ? `import "${STYLE_IMPORT}";\n${output.code}` : output.code,
        loader: output.loader ?? loader,
        warnings: output.warnings?.map((text) => ({ text, location: { file: place.path } })),
        ...output.css ? { pluginData: { ...place.pluginData, style: output.css, styleOf: place } } : {},
      };
    },
  };
}

function createStylePlugin(places: readonly PlaceType[]): Plugin {
  return {
    name: "language-style",
    setup(build) {
      build.onResolve({ filter: /^bundlejs:url\// }, async ({ path, kind }) => {
        const [, index, name] = /^bundlejs:url\/(\d+)\/(.*)$/u.exec(path)!;
        const place = places[Number(index)]!;
        return await build.resolve(name!, { kind, importer: place.path, namespace: place.namespace, resolveDir: toFolder(place.path), pluginData: place.pluginData });
      });
      build.onResolve({ filter: /^bundlejs:style$/ }, ({ importer, pluginData }) => ({ path: `${importer}.css`, namespace: STYLE, pluginData, sideEffects: true }));
      build.onResolve({ filter: /.*/, namespace: STYLE }, async ({ path, kind, importer, pluginData }) => {
        const { styleOf, style: _, ...own } = pluginData;
        const place = styleOf as PlaceType;
        return await build.resolve(path, { kind, importer: importer.slice(0, -4), namespace: place.namespace, resolveDir: toFolder(place.path), pluginData: own });
      });
      build.onLoad({ filter: /.*/, namespace: STYLE }, ({ pluginData }) => ({ contents: pluginData.style, loader: "css", pluginData }));
    },
  };
}
