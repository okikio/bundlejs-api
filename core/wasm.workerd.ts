/**
 * Cloudflare Workers stand-in for `./wasm.ts`, chosen by the `workerd` export
 * condition in `package.json`.
 *
 * `./wasm.ts` holds all of esbuild as a 3.6 MB string. Workers cannot compile
 * WASM from bytes, so in a Worker that string only costs upload size and memory.
 * The Worker passes the module that Wrangler compiled instead.
 */
export const source = (): Promise<Uint8Array> => {
  throw new Error(
    "Workers cannot compile esbuild from bytes. Pass a precompiled module: `init({ wasmModule })`.",
  );
};
export default source;
