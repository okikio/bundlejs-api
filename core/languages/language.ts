import type { ESBUILD } from "../types.ts";

/** One file for a compiler. Only plain data, so a host can run the compiler in another process. */
export interface CompileInputType {
  readonly path: string;
  readonly code: string;
  readonly options: Readonly<Record<string, unknown>>;
  /** Other files that this one imports, by the text of the import. Only style languages use it. */
  readonly files?: Readonly<Record<string, string>>;
}

export interface CompileOutputType {
  readonly code: string;
  /** CSS of the same file, as in Vue and Svelte. */
  readonly css?: string;
  readonly warnings?: readonly string[];
  /** How the engine reads the result. By default the language of the task decides. */
  readonly loader?: ESBUILD.Loader;
}

/** What the plugin knows about a file. */
export interface FileType {
  readonly path: string;
  readonly code: string;
  readonly loader: ESBUILD.Loader;
}

/** What a language needs to know about the build. */
export interface ProjectType {
  /** The output renders HTML text, and does not run in a page. */
  readonly server: boolean;
  readonly jsxImportSource?: string;
  readonly reactCompiler?: boolean;
  /** The build makes a source map. */
  readonly sourcemap?: boolean;
  /** Range for a package of the project: the version that the build uses, or the newest. */
  version(name: string): string;
}

/**
 * A compiler for one file.
 *
 * `program` is a module that exports `default (input: CompileInputType) => CompileOutputType`. Its imports name exact
 * packages, so the text of the program also says which version it is.
 */
export interface TaskType {
  readonly program: string;
  readonly options: Readonly<Record<string, unknown>>;
  /** How the engine reads the result. */
  readonly loader: ESBUILD.Loader;
  /** The program has code that the project chose, so it needs the same care as a compiler of the project. */
  readonly project?: boolean;
  /** The compiler reads other files: how to find them in the code, and which names a file can have. */
  readonly imports?: { readonly pattern: RegExp; candidates(specifier: string): readonly string[] };
}

export interface Language {
  readonly name: string;
  /** Choose the compiler for a file, or nothing if the file is in another language. */
  match(file: FileType, project: ProjectType): TaskType | undefined;
}

/** Extension of a path or URL, without a query: `.svelte` */
export const extensionOf = (path: string): string => /\.[\w]+$/u.exec(path.replace(/[?#].*$/u, ""))?.[0] ?? "";
