const BLOCK = 512;

/** Type flags in a tar header that matter for packages. */
const FILE = "0";
const PAX = "x";
const GNU_LONG_PATH = "L";

export interface EntryType {
  /** Path as the archive has it, for example `package/index.js`. */
  readonly path: string;
  /** Part of the archive, not a copy. */
  readonly content: Uint8Array<ArrayBuffer>;
}

/**
 * List the files in a tar archive. Folders and links are left out, because npm ignores them too.
 *
 * `UntarStream` from `@std/tar` sends each file through a stream in blocks of 512 bytes. A package is in memory anyway,
 * so this only points into it. The 5,326 files of `date-fns` take 15 ms in place of 369 ms on Deno 2.9. It also reads
 * long paths, which `UntarStream` returns as extra files.
 *
 * @throws {Error} When the archive is damaged or incomplete.
 *
 * @example
 * ```ts
 * const bytes = await new Response(body.pipeThrough(new DecompressionStream("gzip"))).bytes();
 * for (const { path, content } of untar(bytes)) console.log(path, content.length);
 * ```
 */
export function* untar(archive: Uint8Array<ArrayBuffer>): Generator<EntryType> {
  const decoder = new TextDecoder();
  const text = (start: number, length: number) => {
    const field = archive.subarray(start, start + length);
    const end = field.indexOf(0);
    return decoder.decode(end < 0 ? field : field.subarray(0, end));
  };

  /** Path from an extra header. It replaces the short one of the next file. */
  let longPath: string | undefined;
  for (let header = 0; header + BLOCK <= archive.length;) {
    if (archive[header] === 0) return;
    verify(archive, header, text(header + 148, 8));

    const size = parseInt(text(header + 124, 12).trim() || "0", 8);
    const start = header + BLOCK;
    if (!(size >= 0) || start + size > archive.length) throw new Error("The archive ends in the middle of a file.");
    const content = archive.subarray(start, start + size);
    const type = text(header + 156, 1) || FILE;
    header = start + Math.ceil(size / BLOCK) * BLOCK;

    if (type === PAX) longPath = paxPath(decoder.decode(content)) ?? longPath;
    else if (type === GNU_LONG_PATH) longPath = decoder.decode(content).replace(/\0+$/u, "");
    else {
      const at = start - BLOCK;
      const prefix = text(at + 257, 5) === "ustar" ? text(at + 345, 155) : "";
      const path = longPath ?? (prefix ? `${prefix}/` : "") + text(at, 100);
      longPath = undefined;
      if (type === FILE && !path.endsWith("/")) yield { path, content };
    }
  }
}

/** Compare the header with its checksum: the sum of its bytes, with the checksum itself read as spaces. */
function verify(archive: Uint8Array, header: number, checksum: string): void {
  let sum = 8 * 32;
  for (let index = 0; index < BLOCK; index++) if (index < 148 || index >= 156) sum += archive[header + index]!;
  if (sum !== parseInt(checksum.trim(), 8)) throw new Error("The archive has a damaged header.");
}

/** Read `path` from records such as `27 path=package/long-name.js\n`. The number is the length of the record. */
function paxPath(records: string): string | undefined {
  return /(?:^|\n)\d+ path=([^\n]*)/u.exec(records)?.[1];
}
