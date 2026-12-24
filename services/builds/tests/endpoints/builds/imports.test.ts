import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { imports } from "../../../endpoints/builds/imports.ts";

describe("imports", () => {
  const cases: [string, string[]][] = [
    [`import React from "react@19"; export * from '@scope/a/b';`, ["react@19", "@scope/a/b"]],
    [`import "side-effect"; await import("lazy");`, ["side-effect", "lazy"]],
    [`import { join } from "jsr:@std/path@1";`, ["jsr:@std/path@1"]],
    [`import "./a.ts"; import "/b"; import "#c"; import "node:fs"; import "fs"; import "data:text/javascript,1";`, []],
    [`import "https://esm.sh/d"; import "unpkg:e@1"; import "github:a/b/main/c.js";`, ["https://esm.sh/d", "unpkg:e@1", "github:a/b/main/c.js"]],
    [`import "left"; import "left/sub";`, ["left", "left/sub"]],
  ];
  for (const [source, expected] of cases) it(source, () => expect(imports(source, [])).toEqual(expected));
  it("leaves out external packages", () => expect(imports(`import "react"; import "vue";`, ["react"])).toEqual(["vue"]));
});
