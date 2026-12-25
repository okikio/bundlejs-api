import type { CompileInputType, CompileOutputType } from "./language.ts";

/** A compiler that is ready to run. */
export type CompileType = (input: CompileInputType) => CompileOutputType | Promise<CompileOutputType>;

export interface StartedType extends AsyncDisposable {
  readonly compile: CompileType;
}

/**
 * Runs bundled compilers.
 *
 * The code comes from npm, or from a project. A server should run it where it has no access to the rest of the server.
 */
export interface Starter {
  /** It keeps the code of a project apart from the server. Only then a server can run the compilers of a project. */
  readonly isolated: boolean;
  /** `code` is one ES module that exports the {@link CompileType} as `default`. */
  start(code: string): Promise<StartedType>;
}

/** Runs compilers in this process. For a tool on your own computer. Works in Deno, Node, Bun and browsers. */
export const inProcess: Starter = {
  isolated: false,
  async start(code) {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    try {
      return { compile: (await import(url)).default, [Symbol.asyncDispose]: () => Promise.resolve() };
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};
