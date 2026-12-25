import type { OptionsType } from "#/resources/builds.ts";
import { isBuiltin } from "@bundle/utils/runtime-builtins";
import { parsePackageName } from "@bundle/utils/parse-package-name";

/** The text after `from`, `import` or `import(`. */
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*(["'])(?<specifier>[^"'\n]+)\1/gu;

/** A path, `#private`, or a scheme without a file behind it. The core resolves these itself. */
const OTHER = /^(?:[./#]|(?:node|bun|cloudflare|data|blob|virtual):)/iu;

/** A source that is not a plain npm name, such as `jsr:`, `unpkg:` or a URL. */
const PREFIX = /^[a-z][\w.+-]*:/iu;

/**
 * List the packages that a source file imports.
 *
 * This only chooses versions early, so that every dependency shares them. The engine still parses the file. A text in
 * a comment that looks like an import costs one registry request, and changes nothing else.
 */
export function imports(source: string, external: readonly string[]): string[] {
  const found = new Set<string>();
  for (const { groups } of source.matchAll(IMPORT)) {
    const specifier = groups!.specifier!;
    if (OTHER.test(specifier) || isBuiltin(specifier)) continue;
    const name = PREFIX.test(specifier) ? specifier : parsePackageName(specifier, { ignoreError: true }).name;
    if (!name || external.includes(name) || external.includes(specifier)) continue;
    found.add(specifier);
  }
  return [...found];
}

/** The code that a compiler writes imports these, and the file itself does not. */
const RUNTIMES: Readonly<Record<string, string>> = { svelte: "svelte", vue: "vue", astro: "astro", tsrx: "@solidjs/web" };

/**
 * List the packages of a project.
 *
 * It does not read the imports of Sass and Less, because `@import "mixins"` is mostly a file.
 */
export function listPackages(files: Readonly<Record<string, string>>, { external, jsxImportSource, compilers }: Pick<OptionsType, "external" | "jsxImportSource" | "compilers">): string[] {
  // A compiler also has one exact version, or the same request could give another result tomorrow
  const found = new Set<string>(compilers.map(({ use }) => use).filter((use) => !use.startsWith("/")));
  for (const [path, text] of Object.entries(files)) {
    const type = /\.(\w+)$/u.exec(path)?.[1] ?? "";
    if (RUNTIMES[type]) found.add(RUNTIMES[type]);
    if (type === "css" && /@import\s+["']tailwindcss|@tailwind\s/u.test(text)) found.add("tailwindcss");
    if (type === "css") for (const { groups } of text.matchAll(/@plugin\s+["'](?<name>[^."'\/][^"']*)["']/gu)) found.add(groups!.name!);
    if (/^(?:[cm]?[jt]sx?|svelte|vue|astro|mdx?|tsrx)$/u.test(type)) for (const name of imports(text, external)) found.add(name);
    if (/^[jt]sx$/u.test(type) && /^(?:solid-js|@solidjs\/web)(?:@|$)/u.test(jsxImportSource)) found.add(jsxImportSource);
  }
  return [...found].filter((name) => !external.includes(name));
}
