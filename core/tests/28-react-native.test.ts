/** Packages for React Native have Flow, JSX in `.js`, and one file for each system. */
import { afterAll, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { flow } from "../languages/flow.ts";
import { bundle, openEngines, run } from "./run.ts";

describe("a file with the types of Flow", () => {
  const project = { server: false, version: () => "latest" };
  const isFlow = (code: string, path = "/a.js", loader: "js" | "ts" = "js") => Boolean(flow.match({ path, code, loader }, project));

  it("says so in the comments before the code", () => {
    expect(isFlow("/**\n * @flow strict\n */\nlet a: number = 1;")).toBe(true);
    expect(isFlow("// Copyright\n\n/* @flow */\nlet a;")).toBe(true);
    // Babel has such a text in the middle, and is not Flow
    expect(isFlow(`let a = 1; /* @flow */ let b = "// @flow";`)).toBe(false);
  });
  it("or has syntax that only Flow has", () => {
    expect(isFlow(`import typeof Text from "./text";`)).toBe(true);
    expect(isFlow("export opaque type Id = string;")).toBe(true);
    expect(isFlow("const a = (b: $ReadOnly<{}>) => b;")).toBe(true);
    expect(isFlow("const a = (b /*: $Keys<T> */) => b;")).toBe(false);
    expect(isFlow(`throw new Error("opaque type is not allowed, or $ReadOnly");`)).toBe(false);
  });
  it("or is in React Native", () => {
    expect(isFlow("let a;", "https://unpkg.com/react-native@0.90.0/index.js")).toBe(true);
    expect(isFlow("let a;", "https://unpkg.com/react-native@0.90.0/index.ts", "ts")).toBe(false);
  });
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
