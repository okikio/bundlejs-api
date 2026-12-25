import { TarStream } from "@std/tar/tar-stream";

/** Pack files as a registry does: gzip, with each path in the folder `package`. */
export async function tarball(files: Record<string, string>): Promise<Uint8Array<ArrayBuffer>> {
  const entries = Object.entries(files).map(([name, text]) => {
    const bytes = new TextEncoder().encode(text);
    return { type: "file" as const, path: `package/${name}`, size: bytes.length, readable: ReadableStream.from([bytes]) };
  });
  const packed = ReadableStream.from(entries).pipeThrough(new TarStream()).pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}
