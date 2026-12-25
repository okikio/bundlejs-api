import type { Language } from "./language.ts";
import { extensionOf } from "./language.ts";

/** Both compilers return the CSS apart, so its imports in the code go away. */
const END = `
const OPTIONS = { internalURL: "astro/compiler-runtime", resultScopedSlot: true, scopedStyleStrategy: "where" };
const toOutput = ({ code, css, diagnostics }) => {
  const errors = diagnostics.filter(({ severity }) => severity === 1 || severity === "error");
  if (errors.length) throw new Error(errors.map(({ text }) => text).join("\\n"));
  const clean = code
    .replace(/^import ["'][^"']*\\?astro&type=style[^"']*["'];?$/gm, "")
    // The runtime does not export this function, and the component does not use its result
    .replace(/,\\s*createMetadata as \\$\\$createMetadata/, "").replace(/^export const \\$\\$metadata = [\\s\\S]*?\\}\\);$/m, "");
  return { code: clean, css: css.join("\\n") };
};`;

/** Since Astro 7: Rust. Its own loader starts workers for threads, and one file at a time needs none. */
const RUST = `
import wasmURL from "@astrojs/compiler-binding-wasm32-wasi@0.6/astro.wasm32-wasi.wasm?url";
import { emnapiAsyncWorkPlugin, emnapiTSFNPlugin, instantiateNapiModule, WASI } from "@napi-rs/wasm-runtime@1.3";
import { createContext } from "@emnapi/runtime";
${END}
async function start() {
  // Its own loader asks for 250 MB, and a Worker of Cloudflare has 128 MB. This is little more than the least it accepts.
  const memory = new WebAssembly.Memory({ initial: 1024, maximum: 65536, shared: true });
  const { napiModule } = await instantiateNapiModule(await (await fetch(wasmURL)).arrayBuffer(), {
    context: createContext(), wasi: new WASI({ version: "preview1" }), asyncWorkPoolSize: 0, plugins: [emnapiAsyncWorkPlugin, emnapiTSFNPlugin],
    onCreateWorker() { throw new Error("The compiler of Astro asked for a thread."); },
    overwriteImports: (imports) => ({ ...imports, env: { ...imports.env, ...imports.napi, ...imports.emnapi, memory } }),
    beforeInit({ instance }) {
      for (const [name, register] of Object.entries(instance.exports)) if (name.startsWith("__napi_register__")) register();
    },
  });
  return napiModule.exports;
}
let started;
export default async ({ path, code }) => {
  const { compileAstroSync } = await (started ??= start());
  return toOutput(compileAstroSync(code, { ...OPTIONS, compact: "none", filename: path, normalizedFilename: path }));
};`;

/** Before Astro 7: Go. */
const GO = `
import { initialize, transform } from "@astrojs/compiler@4/dist/browser/index.js";
import wasmURL from "@astrojs/compiler@4/dist/astro.wasm?url";
${END}
let started;
export default async ({ path, code }) => {
  await (started ??= initialize({ wasmURL }));
  return toOutput(await transform(code, { ...OPTIONS, filename: path, normalizedFilename: path }));
};`;

/** An Astro component always renders on a server. */
export const astro: Language = {
  name: "astro",
  match({ path }, { version }) {
    if (extensionOf(path) !== ".astro") return;
    const isOld = /^[\^~]?[1-6]\./u.test(version("astro"));
    return { program: isOld ? GO : RUST, options: {}, loader: "ts" };
  },
};
