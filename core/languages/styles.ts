import type { Language, TaskType } from "./language.ts";
import { extensionOf } from "./language.ts";

const SASS = `
import { compileString } from "sass@1";
// Without the option url, because with it Sass asks for the address of the page
export default ({ code, files, options: { syntax } }) => {
  const warnings = new Set();
  const { css } = compileString(code, {
    syntax, logger: { warn: (message) => warnings.add(message.trim()), debug() {} },
    importers: [{
      canonicalize: (specifier) => { const name = specifier.replace(/^bundlejs:/, ""); return name in files ? new URL("bundlejs:" + encodeURI(name)) : null; },
      load: (url) => { const name = decodeURI(url.pathname); const contents = files[name]; return { contents, syntax: name.endsWith(".sass") ? "indented" : name.endsWith(".css") ? "css" : "scss" }; },
    }],
  });
  return { code: css, warnings: [...warnings] };
};`;

const LESS = `
import create from "less@4/lib/less/index.js";
import AbstractFileManager from "less@4/lib/less/environment/abstract-file-manager.js";
export default async ({ path, code, files }) => {
  class Files extends AbstractFileManager {
    supports() { return true; }
    loadFile(name) { return name in files ? Promise.resolve({ filename: name, contents: files[name] }) : Promise.reject(new Error(name + " does not exist")); }
  }
  const less = create({ encodeBase64: btoa, mimeLookup: () => "application/octet-stream", charsetLookup: () => "utf-8", getSourceMapGenerator() {} }, [new Files()]);
  // @plugin would run code from the style
  less.PluginLoader = class {};
  return { code: (await less.render(code, { filename: path, javascriptEnabled: false })).css };
};`;

/** `@plugin "x"` and `@config "./x"`: the code that a style of Tailwind loads. */
const MODULE = /@(?:plugin|config)\s+["'](?<name>[^"']+)["']/gu;

/** `names` has each module as the style names it, and what to import for it. */
const toTailwind = (version: string, names: ReadonlyMap<string, string>) => `
import { compile } from "tailwindcss@${version}";
${[...names.values()].map((from, index) => `import * as module${index} from ${JSON.stringify(from)};`).join("\n")}
const modules = { ${[...names.keys()].map((name, index) => `${JSON.stringify(name)}: module${index}`).join(", ")} };
const unwrap = (value) => typeof value === "object" && value !== null && "default" in value ? unwrap(value.default) : value;
export default async ({ code, files, options: { candidates } }) => {
  const { build } = await compile(code, { loadStylesheet: async (id, base) => {
    if (!(id in files)) throw new Error(id + " does not exist");
    return { path: id, base, content: files[id] };
  }, loadModule: async (id, base) => {
    if (!(id in modules)) throw new Error(id + " is not in the first style file");
    return { path: id, base, module: unwrap(modules[id]) };
  } });
  return { code: build(candidates) };
};`;

const IMPORT = /@(?:use|forward|import)\s+(?:\([^)]*\)\s*)?(?:url\(\s*)?["'](?<specifier>[^"']+)["']/gu;

/** Sass finds `a` as `a.scss`, as the partial `_a.scss`, or as the index of a folder. */
function toCandidates(extensions: readonly string[]) {
  return (specifier: string): string[] => {
    if (/^(?:sass:|https?:|data:|\/\/)/u.test(specifier)) return [];
    const [, folder = "", name = ""] = /^(.*\/)?([^/]*)$/u.exec(specifier)!;
    if (/\.(?:s[ac]ss|less|css)$/u.test(name)) return [specifier, `${folder}_${name}`];
    return extensions.flatMap((extension) => [`${specifier}${extension}`, `${folder}_${name}${extension}`, `${specifier}/_index${extension}`, `${specifier}/index${extension}`]);
  };
}

export const styles: Language = {
  name: "styles",
  match({ path, code, loader }, { version }): TaskType | undefined {
    // `.module.scss` stays a CSS module
    const css = loader === "local-css" ? loader : "css";
    switch (extensionOf(path)) {
      case ".scss":
      case ".sass":
        return {
          program: SASS, loader: css, options: { syntax: path.endsWith(".sass") ? "indented" : "scss" },
          imports: { pattern: IMPORT, candidates: toCandidates([".scss", ".sass", ".css"]) },
        };
      case ".less":
        return { program: LESS, loader: css, options: {}, imports: { pattern: IMPORT, candidates: toCandidates([".less", ".css"]) } };
      case ".css": {
        if (!/@import\s+(?:url\(\s*)?["']tailwindcss|@tailwind\s|@theme\b/u.test(code)) return;
        const modules = new Map([...code.matchAll(MODULE)].map(({ groups }) => {
          const name = groups!.name!;
          return [name, name.startsWith(".") ? new URL(name, `file://${path}`).pathname : name];
        }));
        return {
          program: toTailwind(version("tailwindcss"), modules), loader: css, options: {}, project: modules.size > 0,
          imports: { pattern: IMPORT, candidates: (specifier) => [/^tailwindcss$/u.test(specifier) ? "tailwindcss/index.css" : /^tailwindcss\/[\w-]+$/u.test(specifier) ? `${specifier}.css` : specifier] },
        };
      }
    }
  },
};
