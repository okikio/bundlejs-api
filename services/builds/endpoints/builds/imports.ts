import { isBuiltin } from "@bundle/utils/runtime-builtins";
import { parsePackageName } from "@bundle/utils/parse-package-name";

/** The text after `from`, `import` or `import(`. */
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*(["'])(?<specifier>[^"'\n]+)\1/gu;

/** A URL, a path, `#private` or another scheme, such as `node:`. The core resolves these itself. */
const OTHER = /^(?:[./#]|(?!jsr:)[a-z][\w.+-]*:)/iu;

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
    const name = specifier.startsWith("jsr:") ? specifier : parsePackageName(specifier, { ignoreError: true }).name;
    if (!name || external.includes(name) || external.includes(specifier)) continue;
    found.add(specifier);
  }
  return [...found];
}
