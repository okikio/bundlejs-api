import type { CompileInputType, CompileOutputType } from "./language.ts";
import type { Starter } from "./start.ts";
import { decodeBase64, encodeBase64 } from "@std/encoding/base64";
import { encodeHex } from "@std/encoding/hex";

/** The part of a `worker_loaders` binding that this file uses. */
export interface LoaderType {
  get(id: string, code: () => Promise<object>): { getEntrypoint(name?: string | null, options?: object): object };
}

export interface DynamicWorkerOptions {
  /** Longest CPU time for one file, in milliseconds. */
  readonly limit?: number;
  /**
   * Who the compilers are for. Set it for compilers of a project.
   *
   * Two builds with the same compiler share one Dynamic Worker, and its memory. A compiler from a stranger could keep the
   * source of one tenant there, and give it to the next. With a scope, each tenant has its own.
   */
  readonly scope?: string;
}

/** Errors cross as text, because the caller only needs the message. */
const MAIN = `
import { WorkerEntrypoint } from "cloudflare:workers";
import "./wasm.js";
// Not inside the function: Cloudflare only allows \`new Function\` while a Worker starts, and Svelte needs it there
import compile from "./compiler.js";
export default class extends WorkerEntrypoint {
  async compile(input) {
    try {
      const { code, css, loader, warnings } = await compile(input);
      return { output: { code, css, loader, warnings } };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}`;

/**
 * Gives the modules that {@link takeWasm} took out, when a compiler asks for one with its bytes.
 *
 * It changes `WebAssembly` for this Dynamic Worker only, which runs nothing else than the compiler.
 */
const toLookup = (names: readonly string[]) => `
${names.map((name, index) => `import module${index} from "./${name}";`).join("\n")}
const modules = [${names.map((_, index) => `module${index}`).join(", ")}];
const real = WebAssembly;
const toModule = (source) => {
  if (source instanceof real.Module) return source;
  const bytes = ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source);
  const found = bytes.length < 32 ? modules[Number(new TextDecoder().decode(bytes.subarray(8)))] : undefined;
  if (!found) throw new real.CompileError("Cloudflare only runs WASM that is a file of the compiler.");
  return found;
};
const instantiate = async (source, imports) => {
  if (source instanceof real.Module) return await real.instantiate(source, imports);
  const module = toModule(source);
  return { module, instance: await real.instantiate(module, imports) };
};
const read = async (response) => await (await response).arrayBuffer();
function Module(source) { return toModule(source); }
Module.prototype = real.Module.prototype;
Object.setPrototypeOf(Module, real.Module);
globalThis.WebAssembly = Object.assign(Object.create(real), {
  Module, instantiate,
  compile: async (source) => toModule(source),
  compileStreaming: async (response) => toModule(await read(response)),
  instantiateStreaming: async (response, imports) => await instantiate(await read(response), imports),
});`;

/** The first eight bytes of each WASM file, as base64. The last character also has bits of the next byte. */
const WASM = /AGFzbQEAAA[A-D][A-Za-z0-9+/]*={0,2}/gu;
const HEADER = "\0asm\x01\0\0\0";

/**
 * Take the WASM out of the code. Cloudflare compiles WASM when a Worker starts, but not from bytes.
 *
 * The bundle has each WASM file as base64, and its number takes that place.
 */
function takeWasm(code: string): { code: string; files: Uint8Array<ArrayBuffer>[] } {
  const files: Uint8Array<ArrayBuffer>[] = [];
  const rest = code.replace(WASM, (text) => encodeBase64(HEADER + (files.push(decodeBase64(text)) - 1)));
  return { code: rest, files };
}

/**
 * Run each compiler in a Dynamic Worker of Cloudflare: a small Worker that this Worker starts from a text.
 *
 * It has its own memory, no network, no bindings and a CPU limit, so a project can bring its own compiler.
 *
 * The ID is the hash of the code. Cloudflare counts each ID once per day, so a compiler costs the same for one file and
 * for a million files, apart from the requests and the CPU time.
 *
 * @example
 * ```ts
 * // wrangler.jsonc: "worker_loaders": [{ "binding": "LOADER" }]
 * const compilers = createCompilers({ engine, cache, starter: inDynamicWorker(env.LOADER) });
 * ```
 */
export function inDynamicWorker(loader: LoaderType, { limit = 30_000, scope = "" }: DynamicWorkerOptions = {}): Starter {
  return {
    isolated: true,
    async start(text) {
      const id = `compiler-${encodeHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(scope + "\0" + text)))}`;
      const { code, files } = takeWasm(text);
      const names = files.map((_, index) => `${index}.wasm`);
      const worker = () => loader.get(id, () => Promise.resolve({
        compatibilityDate: "2026-04-12",
        mainModule: "main.js",
        modules: {
          "main.js": MAIN,
          "wasm.js": toLookup(names),
          "compiler.js": code,
          ...Object.fromEntries(files.map((bytes, index) => [names[index], { wasm: bytes.buffer }])),
        },
        globalOutbound: null,
        limits: { cpuMs: limit },
      })).getEntrypoint() as { compile(input: CompileInputType): Promise<{ output?: CompileOutputType; error?: string }> };

      return {
        // Ask for it each time, because Cloudflare can stop an idle one
        async compile(input) {
          const { output, error } = await worker().compile(input);
          if (!output) throw new Error(error);
          return output;
        },
        [Symbol.asyncDispose]: () => Promise.resolve(),
      };
    },
  };
}
