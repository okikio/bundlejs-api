import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { locate } from "../resources/bundler/modules.ts";

describe("the package of a module", () => {
  const mounts = { "/__tarballs__/abc": "clsx@2.1.1" };
  for (const [input, name, path] of [
    ["http-url:https://unpkg.com/@scope/a@1.0.0/dist/a.js", "@scope/a@1.0.0", "dist/a.js"],
    ["http-url:https://esm.sh/clsx@2.1.1/es2022/clsx.mjs", "clsx@2.1.1", "es2022/clsx.mjs"],
    ["http-url:https://cdn.jsdelivr.net/npm/clsx@2.1.1/dist/clsx.mjs", "clsx@2.1.1", "dist/clsx.mjs"],
    ["http-url:https://cdn.jsdelivr.net/gh/lukeed/clsx@v2.1.1/src/index.js", "github:lukeed/clsx@v2.1.1", "src/index.js"],
    ["http-url:https://raw.githubusercontent.com/lukeed/clsx/master/src/index.js", "github:lukeed/clsx@master", "src/index.js"],
    ["http-url:https://cdn.skypack.dev/-/clsx@v2.1.1-wCGf6vck/dist=es2019,mode=imports/optimized/clsx.js", "clsx@2.1.1", "dist=es2019,mode=imports/optimized/clsx.js"],
    ["http-url:https://jsr.io/@std/bytes/1.0.6/concat.ts", "jsr:@std/bytes@1.0.6", "concat.ts"],
    ["virtual-filesystem:/__tarballs__/abc/dist/clsx.mjs", "clsx@2.1.1", "dist/clsx.mjs"],
    ["virtual-filesystem:/index.tsx", undefined, "/index.tsx"],
    ["http-url:https://example.com/a.js", undefined, "https://example.com/a.js"],
  ] as const) it(input, () => expect(locate(input, mounts)).toEqual({ ...name ? { package: name } : {}, path }));
});
