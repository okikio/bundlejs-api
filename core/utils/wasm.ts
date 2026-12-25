/** The names that a WebAssembly file imports and exports, read from its bytes. A Worker cannot compile it to ask. */
export interface WasmNamesType {
  /** Modules in the import section, each one once. */
  readonly imports: readonly string[];
  readonly exports: readonly string[];
}

const MAGIC = 0x6d736100;
const IMPORTS = 2;
const EXPORTS = 7;

/** @throws {TypeError} When the bytes are not WebAssembly. */
export function readWasm(bytes: Uint8Array): WasmNamesType {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || view.getUint32(0, true) !== MAGIC) throw new TypeError("This is not a WebAssembly file.");

  let at = 8;
  /** LEB128: seven bits in each byte, and the high bit says that more follow. */
  const number = () => {
    let value = 0;
    for (let shift = 0;; shift += 7) {
      const byte = view.getUint8(at++);
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
    }
  };
  const text = () => {
    const length = number();
    return new TextDecoder().decode(bytes.subarray(at, at += length));
  };
  const limits = () => {
    const flags = number();
    number();
    if (flags & 1) number();
    if (flags & 8) number();
  };
  const reference = () => {
    // 0x63 and 0x64 have a heap type after them. Every other type is one byte.
    const type = view.getUint8(at++);
    if (type === 0x63 || type === 0x64) number();
  };

  const imports = new Set<string>();
  const exports: string[] = [];
  while (at < bytes.length) {
    const section = view.getUint8(at++);
    const end = number() + at;
    if (section === IMPORTS) {
      for (let count = number(); count > 0; count--) {
        imports.add(text());
        text();
        switch (view.getUint8(at++)) {
          case 0: number(); break; // function
          case 1: reference(); limits(); break; // table
          case 2: limits(); break; // memory
          case 3: reference(); at++; break; // global
          case 4: at++; number(); break; // tag
        }
      }
    } else if (section === EXPORTS) {
      for (let count = number(); count > 0; count--) {
        exports.push(text());
        at++;
        number();
      }
    }
    at = end;
  }
  return { imports: [...imports], exports };
}
