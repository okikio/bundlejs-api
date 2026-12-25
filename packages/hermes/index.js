// @ts-self-types="./index.d.ts"
import create from "./dist/hermesc.js";

/** Start the compiler. */
export function createHermes() {
  const wasm = create();
  const encoder = new TextEncoder();

  /** Put a text with a zero at its end in the memory of the WASM. */
  function write(text) {
    const bytes = encoder.encode(text);
    const pointer = wasm._malloc(bytes.length + 1);
    if (!pointer) throw new RangeError("This script is too large.");
    wasm.HEAPU8.set(bytes, pointer);
    wasm.HEAPU8[pointer + bytes.length] = 0;
    return { pointer, size: bytes.length };
  }

  return {
    version: wasm._hermes_version(),
    compile(code, { name = "index.js" } = {}) {
      const source = write(code);
      const file = write(name);
      const result = wasm._hermes_compile(source.pointer, source.size, file.pointer);
      try {
        const error = wasm._hermes_error(result);
        if (error) throw new SyntaxError(wasm.UTF8ToString(error));
        const start = wasm._hermes_bytes(result);
        // A copy, because the next call uses this memory again
        return wasm.HEAPU8.slice(start, start + wasm._hermes_size(result));
      } finally {
        wasm._hermes_free(result);
        wasm._free(source.pointer);
        wasm._free(file.pointer);
      }
    },
  };
}
