import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { untar } from "./untar.ts";

/** Write a tar entry by the format, so that the test does not depend on the reader. */
function entry(path: string, body: string, type = "0", prefix = ""): Uint8Array<ArrayBuffer> {
  const content = new TextEncoder().encode(body);
  const block = new Uint8Array(512 + Math.ceil(content.length / 512) * 512);
  const put = (text: string, at: number) => block.set(new TextEncoder().encode(text), at);
  put(path, 0);
  put(content.length.toString(8).padStart(11, "0"), 124);
  put(" ".repeat(8), 148);
  put(type, 156);
  put("ustar\x0000", 257);
  put(prefix, 345);
  put(block.subarray(0, 512).reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0") + "\0 ", 148);
  block.set(content, 512);
  return block;
}
const archive = (...entries: Uint8Array<ArrayBuffer>[]) => new Uint8Array([...entries, new Uint8Array(1024)].flatMap((part) => [...part]));
const read = (bytes: Uint8Array<ArrayBuffer>) => [...untar(bytes)].map(({ path, content }) => [path, new TextDecoder().decode(content)]);

describe("untar", () => {
  it("lists files with their content, also an empty one", () => {
    const bytes = archive(entry("package/a.js", "x".repeat(600)), entry("package/empty", ""), entry("package/b.js", "b"));
    expect(read(bytes)).toEqual([["package/a.js", "x".repeat(600)], ["package/empty", ""], ["package/b.js", "b"]]);
  });

  it("joins the two parts of a path", () => expect(read(archive(entry("b.js", "b", "0", "package/a")))).toEqual([["package/a/b.js", "b"]]));

  const long = `package/${"long/".repeat(60)}name.js`;
  it("reads a long path from a pax header, for one file only", () => {
    const record = ` path=${long}\n`;
    const pax = `${record.length + 3}${record}`;
    expect(read(archive(entry("PaxHeader/name.js", pax, "x"), entry("short", "1"), entry("next", "2")))).toEqual([[long, "1"], ["next", "2"]]);
  });
  it("reads a long path from a GNU header", () => {
    expect(read(archive(entry("././@LongLink", `${long}\0`, "L"), entry("short", "1")))).toEqual([[long, "1"]]);
  });

  it("leaves out folders, links and global headers", () => {
    expect(read(archive(entry("pax_global_header", "52 comment=x\n", "g"), entry("package/", "", "5"), entry("link", "", "2"), entry("a", "a")))).toEqual([["a", "a"]]);
  });

  it("refuses a damaged header", () => {
    const bytes = archive(entry("a", "a"));
    bytes[0] = 98;
    expect(() => read(bytes)).toThrow("damaged header");
  });
  it("refuses an archive that stops early", () => expect(() => read(entry("a", "x".repeat(600)).slice(0, 900))).toThrow("middle of a file"));
});
