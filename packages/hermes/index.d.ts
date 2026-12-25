export interface HermesOptions {
  /** Name of the file in errors. @default "index.js" */
  readonly name?: string;
}

export interface Hermes {
  /** Version of the bytecode. An app starts only with the version of its own engine: 99 for React Native 0.89. */
  readonly version: number;
  /**
   * Compile a script to bytecode, with the same bytes as a release of React Native.
   *
   * It must be a script, so bundle it as `iife` or `cjs` first. An error in the script is a `SyntaxError`, with line and column.
   */
  compile(code: string, options?: HermesOptions): Uint8Array<ArrayBuffer>;
}

/**
 * Start the compiler of Hermes. It is WebAssembly, so it runs in Deno, Node, browsers and Dynamic Workers of Cloudflare.
 *
 * A complete app needs about 60 MB of memory. Drop the object to give it back.
 *
 * @example
 * ```ts
 * const hermes = createHermes();
 * await Deno.writeFile("index.hbc", hermes.compile("print('hello');"));
 * ```
 */
export declare function createHermes(): Hermes;
