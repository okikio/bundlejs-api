/**
 * Cloudflare Workers stand-in for the encoded compressor WASM, chosen by the
 * `workerd` export condition in `package.json`.
 *
 * Workers cannot compile WASM from bytes. The Worker passes compiled modules
 * through `compress(inputs, opts, modules)` instead.
 */
export const source = (): Promise<Uint8Array> => {
  throw new Error(
    "Workers cannot compile compressors from bytes. Pass precompiled modules: `compress(inputs, opts, modules)`.",
  );
};
export default source;
