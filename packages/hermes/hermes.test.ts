/** Compares with the compiler of React Native. Run it with `mise run test --suite hermes`, after a build. */
import { after, before, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import type { Hermes } from "./index.d.ts";

/** The compiler that React Native 0.89 uses. It has 48 MB, so it is not a dependency. */
const NATIVE = "https://registry.npmjs.org/hermes-compiler/-/hermes-compiler-260318099.0.9.tgz";

async function command(program: string, args: string[], stdin?: ReadableStream<Uint8Array>): Promise<void> {
  const child = new Deno.Command(program, { args, stdin: stdin ? "piped" : "null", stderr: "piped" }).spawn();
  await stdin?.pipeTo(child.stdin);
  const { success, stderr } = await child.output();
  if (!success) throw new Error(new TextDecoder().decode(stderr));
}

describe("hermes", () => {
  let hermes: Hermes;
  let folder: string;
  before(async () => {
    hermes = (await import("./index.js")).createHermes();
    folder = await Deno.makeTempDir();
    await command("tar", ["-xz", "-C", folder], (await fetch(NATIVE)).body!);
  });
  after(() => Deno.remove(folder, { recursive: true }));

  async function native(code: string): Promise<Uint8Array> {
    const program = `${folder}/package/hermesc/${Deno.build.os === "darwin" ? "osx-bin" : "linux64-bin"}/hermesc`;
    await Deno.chmod(program, 0o755);
    await Deno.writeTextFile(`${folder}/index.js`, code);
    await command(program, ["-O", "-w", "-emit-binary", "-output-source-map", "-out", `${folder}/index.hbc`, `${folder}/index.js`]);
    return await Deno.readFile(`${folder}/index.hbc`);
  }

  for (const [name, code] of Object.entries({
    "a small script": `print("hello");`,
    "new syntax": `class A { #a = 1; static { A.b = 2; } get a() { return this.#a ?? A?.b; } } function* f() { yield* [1n]; } async function g() { return await f(); } print(new A().a, [...new Set([1])]);`,
    "text that is not English": `print("héllo ✓ 日本語 👍");`,
    "enough functions to inline": Array.from({ length: 2_000 }, (_, index) => `function f${index}(a) { return a > ${index} ? f${(index + 7) % 2_000}(a - 1) : { a, b: "${index}" }; }`).join("\n"),
  })) {
    it(`gives the same bytes as React Native for ${name}`, async () => {
      expect(hermes.compile(code)).toEqual(new Uint8Array(await native(code)));
    });
  }
  it("says where an error is, and works after it", () => {
    expect(() => hermes.compile("let a = 1;\nlet b = ;")).toThrow(SyntaxError);
    expect(() => hermes.compile("let a = 1;\nlet b = ;")).toThrow("2:9");
    expect(hermes.compile("1").length).toBeGreaterThan(100);
  });
  it("has the version of React Native 0.89", () => expect(hermes.version).toBe(99));
});
