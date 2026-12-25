import type { ESBUILD } from "../types.ts";

/**
 * The part of a bundler that plugins may use.
 *
 * It is a subset of esbuild's `PluginBuild`, so esbuild runs these plugins
 * without an adapter, and another engine has only two hooks and one method to
 * provide. Keep it small: each addition must work on every engine.
 */
export type PluginBuild = Pick<ESBUILD.PluginBuild, "onResolve" | "onLoad" | "resolve"> & {
  readonly initialOptions: Pick<ESBUILD.BuildOptions, "resolveExtensions" | "sourcemap">;
};

/** A source of modules. The same plugin runs on every engine. */
export interface Plugin {
  readonly name: string;
  setup(build: PluginBuild): void | Promise<void>;
}

/** Input for one build. Options have esbuild's names and meaning on every engine. */
export interface BuildInputType extends Omit<ESBUILD.BuildOptions, "plugins" | "write"> {
  /** Asked in order. The first plugin that returns a result decides. */
  plugins: Plugin[];

  /**
   * The module that exports each global name, such as `Buffer`. The engine imports the ones that the code uses.
   *
   * Give each name its own module. esbuild can keep a whole module for one name.
   */
  globals?: Readonly<Record<string, string>>;
}

/** Output files of one build. They stay in memory. */
export type BuildOutputType = ESBUILD.BuildResult & { outputFiles: ESBUILD.OutputFile[] };

/**
 * A bundler that is ready to run many builds.
 *
 * The host creates an engine, passes it to each build, and closes it. The host
 * also chooses the binary: native, embedded WASM, or WASM that its platform
 * compiled. `core` never starts an engine itself, so importing `core` has no
 * effect on the process.
 */
export interface Engine extends AsyncDisposable {
  readonly name: string;
  /** Version of the bundler. A new version can change the output for the same input. */
  readonly version: string;

  /** The engine that bundles CSS, when this one cannot. */
  readonly css?: Engine;
  /** The engine runs `import defer` itself. */
  readonly defer?: boolean;

  /** Run one build. Builds may run at the same time. Rejects with `errors` when the source is not valid. */
  build(input: BuildInputType): Promise<BuildOutputType>;

  /** Turn messages into text for a terminal. */
  format(messages: ESBUILD.PartialMessage[], options: ESBUILD.FormatMessagesOptions): Promise<string[]>;

  /** Describe which inputs take up space in the output. */
  analyze(metafile: ESBUILD.Metafile, options?: ESBUILD.AnalyzeMetafileOptions): Promise<string>;
}
