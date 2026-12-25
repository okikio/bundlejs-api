import type { CompileInputType, CompileOutputType } from "./language.ts";
import type { CompileType } from "./compilers.ts";

export interface WorkerOptions {
  /** Longest time for one file, in milliseconds. After it the worker stops, and the next file starts a new one. */
  readonly limit?: number;
}

/** Runs inside the worker. `CODE` is the address of the compiler. */
const MAIN = `
let run;
self.onmessage = async ({ data: [id, input] }) => {
  try {
    run ??= (await import(CODE)).default;
    const { code, css, warnings } = await run(input);
    self.postMessage([id, { code, css, warnings }]);
  } catch (error) {
    self.postMessage([id, undefined, error instanceof Error ? error.message : String(error)]);
  }
};`;

const toUrl = (code: string) => URL.createObjectURL(new Blob([code], { type: "text/javascript" }));

/**
 * Start a compiler in a worker of its own, for a server that accepts files from strangers.
 *
 * The compiler cannot reach the memory of the server, and an endless loop stops at the limit. In Deno it also has no
 * permissions, so it reads no files, variables or network. That needs the flag `--unstable-worker-options`.
 *
 * @example
 * ```ts
 * const compilers = createCompilers({ engine, cache, start: startInWorker() });
 * ```
 */
export function startInWorker({ limit = 30_000 }: WorkerOptions = {}): (code: string) => Promise<CompileType> {
  return (code) => {
    // The address stays valid, because each new worker reads it again
    const main = toUrl(MAIN.replace("CODE", JSON.stringify(toUrl(code))));
    let worker: Worker | undefined;
    let next = 0;
    const waiting = new Map<number, { resolve(output: CompileOutputType): void; reject(error: Error): void }>();

    function stop(error: Error) {
      worker?.terminate();
      worker = undefined;
      for (const { reject } of waiting.values()) reject(error);
      waiting.clear();
    }
    function open(): Worker {
      const opened = new Worker(main, { type: "module", ...{ deno: { permissions: "none" } } });
      opened.onmessage = ({ data: [id, output, error] }) => {
        const call = waiting.get(id);
        waiting.delete(id);
        if (output) call?.resolve(output);
        else call?.reject(new Error(error));
      };
      opened.onerror = (event) => {
        event.preventDefault();
        stop(new Error(event.message));
      };
      return opened;
    }

    return Promise.resolve(async (input: CompileInputType) => {
      worker ??= open();
      const id = next++;
      const { promise, resolve, reject } = Promise.withResolvers<CompileOutputType>();
      waiting.set(id, { resolve, reject });
      const timer = setTimeout(() => stop(new Error(`The compiler needed more than ${limit} ms.`)), limit);
      worker.postMessage([id, input]);
      return await promise.finally(() => clearTimeout(timer));
    });
  };
}
