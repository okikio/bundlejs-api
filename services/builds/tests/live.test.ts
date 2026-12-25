/** Real packages from the real registries. Fails when a source changes something that a build depends on. */
import { expect } from "@std/expect";
import { describe, it } from "@std/testing/bdd";
import { FetchCache } from "@bundle/utils/fetch-and-cache";
import { esbuildVersions } from "@bundle/core/engine/esbuild/versions";
import { open } from "./fixtures/service.ts";

const cache = new FetchCache();

/** Build a link, and return the reply with the largest module. */
async function build(query: string) {
  await using api = open(cache, { wait: 120_000, sources: [esbuildVersions(cache)] });
  const reply = await api.get(`/v1/builds?${query}`);
  const body = await reply.json();
  if (reply.status !== 200) return { status: reply.status, body, code: "", largest: undefined };
  const { modules } = await (await api.get(body.links.modules)).json();
  return { status: 200, body, code: await (await api.get(body.links.output)).text(), largest: modules[0]?.package };
}

for (const engine of ["esbuild", "rolldown"]) {
  describe(`live, with ${engine}`, () => {
    for (const [query, largest] of [
      ["q=react@19.2.0,react-dom@19.2.0/client", "react-dom@19.2.0"],
      ["q=clsx@2.1.1,clsx@1.2.1", /^clsx@/],
      ["q=three@0.170.0", "three@0.170.0"],
      // Each source in section 6 of the behavior document
      ["q=unpkg:clsx@2.1.1", "clsx@2.1.1"],
      ["q=esm.sh:clsx@2.1.1", "clsx@2.1.1"],
      ["q=esm:clsx@2.1.1", "clsx@2.1.1"],
      ["q=jsdelivr:clsx@2.1.1", "clsx@2.1.1"],
      ["q=esm.run:clsx@2.1.1", "clsx@2.1.1"],
      ["q=skypack:clsx@2.1.1", "clsx@2.1.1"],
      ["q=npm:clsx@2.1.1", "clsx@2.1.1"],
      ["q=clsx@2.1.1&cdn=npm", "clsx@2.1.1"],
      ["q=clsx@2.1.1&cdn=https://esm.sh", "clsx@2.1.1"],
      ["q=jsr:@std/bytes@1.0.6", "jsr:@std/bytes@1.0.6"],
      ["q=github:lukeed/clsx/master/src/index.js", "github:lukeed/clsx@master"],
      ["q=jsdelivr.gh:lukeed/clsx@v2.1.1/src/index.js", "github:lukeed/clsx@v2.1.1"],
      ["q=deno:std@0.224.0/bytes/concat.ts", "std@0.224.0"],
      ["q=https://pkg.pr.new/@tanstack/react-query@7988", /./],
      ["q=https://registry.npmjs.org/clsx/-/clsx-2.1.1.tgz", "clsx@2.1.1"],
      ["q=https://cdn.jsdelivr.net/npm/clsx@2.1.1/%2Besm", "clsx@2.1.1"],
      ["q=https://esm.sh/clsx@2.1.1?target=es2022", "clsx@2.1.1"],
    ] as const) {
      it(query, async () => {
        const found = await build(`${query}&engine=${engine}`);
        expect([found.status, found.body.messages ?? found.body.detail]).toEqual([200, undefined]);
        expect(found.largest).toEqual(typeof largest === "string" ? largest : expect.stringMatching(largest));
      });
    }

    it("has one React when it comes from two places", async () => {
      const { code } = await build(`q=react-dom@19.2.0/client,esm.sh:react@19.2.0&engine=${engine}`);
      expect([...new Set(code.match(/\b19\.\d+\.\d+\b/g))]).toEqual(["19.2.0"]);
    });

    it("refuses another version than the request, which Skypack sends without an error", async () => {
      const { status, body } = await build(`q=skypack:react@19&engine=${engine}`);
      expect([status, body.messages?.join()]).toEqual([422, expect.stringContaining("Skypack sent react@")]);
    });
  });
}

describe("live, with another version of esbuild", () => {
  for (const [range, version] of [["0.20", "0.20.2"], ["0.21.5", "0.21.5"], ["0.25", "0.25.12"]] as const) {
    it(`${range} builds with ${version}`, async () => {
      const found = await build(`q=react@19.2.0,react-dom@19.2.0/client&engine=esbuild@${range}`);
      expect([found.status, found.body.engine]).toEqual([200, { name: "esbuild", version }]);
      expect(found.largest).toBe("react-dom@19.2.0");
    });
  }

  it("refuses a version that does not exist", async () => {
    expect((await build("q=clsx@2.1.1&engine=esbuild@99")).status).toBe(404);
  });
});

/** The real compilers. The page shows which part of a language each project uses. */
const PROJECTS: Record<string, { files: Record<string, string>; options?: object; js?: RegExp; css?: RegExp }> = {
  "Solid 1": {
    files: { "/index.tsx": `import { render } from "solid-js@1/web"; export const start = (page) => render(() => <b>{1}</b>, page);` },
    js: /<b>/u,
  },
  "Solid 2": {
    files: { "/index.tsx": `import { render } from "@solidjs/web"; import { App } from "./App"; export const start = (page) => render(() => <App />, page);`, "/App.tsx": `import { createSignal } from "solid-js"; export const App = () => { const [count] = createSignal<number>(1); return <b class="count">{count()}</b>; };` },
    js: /<b class=/u,
  },
  "Svelte, with TypeScript and Sass": {
    files: { "/index.tsx": `export { default } from "./App.svelte";`, "/App.svelte": `<script lang="ts">import { state } from "./state.svelte.ts"; let count: number = $state(1);</script><b>{count + state.count}</b><style lang="scss">$color: red; b { color: $color; }</style>`, "/state.svelte.ts": `export const state: { count: number } = $state({ count: 2 });` },
    css: /b\.svelte-\w+\{color:red\}/u,
  },
  "Vue, with a scope": {
    files: { "/index.tsx": `export { default } from "./App.vue";`, "/App.vue": `<script setup lang="ts">const count: number = 1;</script><template><b>{{ count }}</b></template><style scoped>b { color: red; }</style>` },
    css: /b\[data-v-\w+\]\{color:red\}/u,
  },
  MDX: { files: { "/index.tsx": `export { default } from "./page.mdx";`, "/page.mdx": "# Title\n\n<b>text</b>" }, options: { jsx: "automatic" }, js: /Title/u },
  Astro: { files: { "/index.tsx": `export { default } from "./Page.astro";`, "/Page.astro": `---\nconst title: string = "Title";\n---\n<b>{title}</b><style>b { color: red }</style>` }, options: { runtime: "node" }, js: /Title/u, css: /color:red/u },
  "Bootstrap, from Sass": { files: { "/index.tsx": `import "./style.scss";`, "/style.scss": `$primary: #123456; @import "bootstrap/scss/bootstrap";` }, css: /#123456/u },
  "Vue, with a CSS module": {
    files: { "/index.tsx": `export { default } from "./A.vue";`, "/A.vue": `<script setup lang="ts">const x: number = 1;</script><template><b :class="$style.big">{{ x }}</b></template><style module>.big { color: red }</style>` },
    options: { external: ["vue"] }, js: /\$style:\{big:[`"']big_\w+/u, css: /\.big_\w+\{color:red\}/u,
  },
  "Tailwind, with a plugin and a file of the project": {
    files: {
      "/index.tsx": `import "./a.css"; export const names = "prose tall-3 text-brand";`,
      "/a.css": `@import "tailwindcss"; @plugin "@tailwindcss/typography"; @plugin "./tall.ts"; @config "./tailwind.config.ts";`,
      "/tall.ts": `import plugin from "tailwindcss/plugin"; export default plugin(({ matchUtilities }) => matchUtilities({ tall: (value) => ({ height: value + "px" }) }, { values: { 3: "300" } }));`,
      "/tailwind.config.ts": `export default { theme: { extend: { colors: { brand: "#123456" } } } };`,
    },
    options: {}, css: /(?=[\s\S]*\.prose)(?=[\s\S]*\.tall-3\{height:300px\})(?=[\s\S]*#123456)/u,
  },
  "React Compiler": {
    files: { "/index.tsx": `import { useState } from "react"; export function Counter({ name }: { name: string }) { const [count, set] = useState(0); return <b onClick={() => set(count + 1)}>{name}{count}</b>; }` },
    options: { reactCompiler: true, external: ["react"] }, js: /react\/compiler-runtime/u,
  },
  "Flow, with the syntax of React Native": {
    files: { "/index.tsx": `export * from "./view.js";`, "/view.js": `/** @flow */\nexport component View(ref: Ref, 'data-id' as id: string = "x") renders Text { return match (id) { { kind: "a", const name } => name, _ => id }; }` },
    options: {}, js: /function \w+\(\{\s*ref/u,
  },
  "JSX for Vue": { files: { "/index.tsx": `import { ref } from "vue"; export default () => <input v-model={ref("").value} />;` }, options: { external: ["vue"] }, js: /onUpdate:modelValue/u },
  "vanilla-extract, with a compiler of the project": {
    files: {
      "/index.tsx": `export { box } from "./box.css.ts";`,
      "/box.css.ts": `import { style } from "@vanilla-extract/css"; import { red } from "./colors"; export const box = style({ color: red });`,
      "/colors.ts": `export const red = "red";`,
      "/tools/styles.ts": `
        import { setAdapter } from "@vanilla-extract/css/adapter";
        import { setFileScope } from "@vanilla-extract/css/fileScope";
        import { transformCss } from "@vanilla-extract/css/transformCss";
        export default async ({ path, load }) => {
          const cssObjs = [], localClassNames = [];
          setAdapter({ appendCss: (css) => cssObjs.push(css), registerClassName: (name) => localClassNames.push(name), registerComposition() {}, markCompositionUsed() {}, onEndFileScope() {}, getIdentOption: () => "short" });
          setFileScope(path);
          const values = Object.entries(await load()).map(([name, value]) => "export const " + name + " = " + JSON.stringify(value) + ";");
          return { code: values.join(""), css: transformCss({ cssObjs, localClassNames, composedClassLists: [] }).join("") };
        };`,
    },
    options: { compilers: [{ files: "**/*.css.ts", use: "/tools/styles.ts", loader: "js", run: true }] }, css: /\{color:red\}/u,
  },
  "Panda CSS, with a compiler that reads the whole project": {
    files: {
      "/index.tsx": `import { css } from "./styled-system/css"; import "./panda.css"; export default css({ color: "red.500" });`,
      "/styled-system/css.ts": `export const css = (styles: object) => Object.keys(styles).join();`,
      "/panda.css": "@layer utilities;",
      "/tools/panda.ts": `
        import { mergeConfigs } from "@pandacss/config@1/merge";
        import { Generator } from "@pandacss/generator@1";
        import { Project } from "@pandacss/parser@1";
        import { preset as base } from "@pandacss/preset-base@1";
        import { preset as panda } from "@pandacss/preset-panda@1";
        export default ({ files }) => {
          const config = { ...mergeConfigs([{ outdir: "styled-system" }, panda, base]), cwd: "/" };
          const context = new Generator({ config, hooks: {}, dependencies: [], path: "/panda.config.ts", serialized: "", deserialize: () => config, tsconfig: {} });
          const paths = Object.keys(files).filter((path) => path.endsWith(".tsx"));
          const project = new Project({ useInMemoryFileSystem: true, getFiles: () => paths, readFile: (path) => files[path], hooks: {}, parserOptions: { ...context.parserOptions, join: (...parts) => parts.join("/") } });
          for (const path of paths) project.parseSourceFile(path, context.parserOptions.encoder);
          const sheet = context.createSheet();
          context.appendParserCss(sheet);
          return { code: context.getCss(sheet) };
        };`,
    },
    options: { compilers: [{ files: "/panda.css", use: "/tools/panda.ts", loader: "css" }] }, css: /color:var\(--colors-red-500\)/u,
  },
  "Emotion, with a plugin of Babel": {
    files: { "/index.tsx": `import { css } from "@emotion/css"; export const box = css\`color: red;\`;` },
    options: { external: ["@emotion/css"], compilers: [{ files: "**/*.tsx", use: "@emotion/babel-plugin", as: "babel", options: { autoLabel: "always", labelFormat: "mine-[local]" } }] }, js: /mine-box/u,
  },
  "SVG as a component, with a plugin of Rollup": {
    files: { "/index.tsx": `export { default } from "./icon.svg";`, "/icon.svg": `<svg width="1"><path d="M0 0h9v9z" /></svg>` },
    options: { external: ["react"], jsx: "automatic", compilers: [{ files: "**/*.svg", use: "@svgr/rollup", as: "rollup", loader: "jsx" }] }, js: /path/u,
  },
  Less: { files: { "/index.tsx": `import "./style.less";`, "/style.less": `@import "colors"; a { b { color: @main; } }`, "/colors.less": "@main: red;" }, css: /a b\{color:red\}/u },
  Tailwind: { files: { "/index.tsx": `import "./style.css"; export const names = "flex p-4 hover:underline";`, "/style.css": `@import "tailwindcss";` }, css: /\.p-4\{/u },
};

describe("live, with a compiler", () => {
  for (const [name, { files, options, js, css }] of Object.entries(PROJECTS)) {
    it(name, async () => {
      await using api = open(cache, { wait: 120_000 });
      const reply = await api.post({ files, options });
      const body = await reply.json();
      expect(body.messages).toBeUndefined();
      expect(reply.status).toBe(200);
      if (js) expect(await (await api.get(body.links.output)).text()).toMatch(js);
      const style = body.files.find(({ path }: { path: string }) => path.endsWith(".css"));
      if (css) expect(await (await api.get(`/v1/builds/${body.id}/files/${style?.path}`)).text()).toMatch(css);
    });
  }
});
