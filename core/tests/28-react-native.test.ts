/** Packages for React Native have Flow, JSX in `.js`, and one file for each system. */
import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { rewriteSyntax } from "../utils/flow-syntax.ts";
import { maybeStripFlow } from "../utils/flow-strip.ts";
import { bundle, openEngines, run } from "./run.ts";

const flow = (source: string) => {
  const { contents } = maybeStripFlow(new TextEncoder().encode(`/** @flow */\n${source}`));
  return (typeof contents === "string" ? contents : new TextDecoder().decode(contents)).replace(/\s+/gu, " ").trim();
};

describe("syntax of Flow", () => {
  it("a component is a function with its props", () => {
    expect(flow(`export default component View(ref: Ref, 'data-id' as id: string = "x", size?: number, ...rest: Props) renders Text { return id; }`))
      .toContain(`export default function View({ref , 'data-id': id = "x", size , ...rest }) { return id; }`);
    expect(flow(`component Empty() { return 1; }`)).toContain("function Empty() { return 1; }");
  });
  it("a hook is a function", () => expect(flow(`export hook useSize(a: number): number { return a; }`)).toContain("export function useSize(a ) { return a; }"));
  it("an enum uses the package of Metro", () => {
    expect(flow(`enum Mode { On = 1, Off = 0 }`)).toContain(`const Mode = require("flow-enums-runtime")({ On: 1, Off: 0 });`);
    expect(flow(`export enum Mode { On, Off }`)).toContain(`export const Mode = require("flow-enums-runtime").Mirrored(["On","Off"]);`);
  });
  it("`match` compares values", () => {
    const source = `export default [1, 2, 3].map((n) => match (n) { 1 | 2 => "low", _ => "high" });`;
    expect(flow(source)).toContain(`((value) => value === 1 || value === 2 ? ("low") : ("high"))(n)`);
    expect(flow(`match (a) { Mode.On => { f(); } _ => { g(); } }`)).toContain("{ const value = a; if (value === Mode.On) { f(); } else { g(); } }");
  });
  it("does not parse a file without this syntax", () => expect(rewriteSyntax("this is not code", "same")).toBe("same"));
});

describe("react-native", () => {
  const { engines, close } = openEngines();
  afterAll(close);
  const files = { "/a.js": `export default "any";`, "/a.native.js": `export default "native";`, "/a.ios.js": `export default "ios";`, "/b.js": `export default "any";`, "/b.native.js": `export default "native";`, "/b.web.js": `export default "web";` };

  for (const engine of engines) {
    describe(engine.name, () => {
      const source = `import a from "./a"; import b from "./b"; export default [a, b, __DEV__];`;
      for (const [runtime, expected] of [["react-native", ["ios", "native", false]], ["react-native-android", ["native", "native", false]]] as const) {
        it(`${runtime} reads the files for its system`, async () => {
          expect((await run((await bundle(engine, { "/index.tsx": source, ...files }, { runtime })).js)).default).toEqual(expected);
        });
      }
      it("a browser does not read them", async () => {
        const { js } = await bundle(engine, { "/index.tsx": `import a from "./a"; export default a;`, ...files });
        expect((await run(js)).default).toBe("any");
      });
      it("a `.js` file can have JSX", async () => {
        const { js } = await bundle(engine, { "/index.tsx": `export { default } from "./view";`, "/view.js": `export default <view-check />;` }, { runtime: "react-native", esbuild: { external: ["react"] } });
        expect(js).toContain("react/jsx-runtime");
      });
      it("keeps a CommonJS file behind `export *`", async () => {
        const { js } = await bundle(engine, { "/index.tsx": `export * from "./c.cjs";`, "/c.cjs": `exports.name = "still here";` });
        expect(js).toContain("still here");
      });
    });
  }
});
