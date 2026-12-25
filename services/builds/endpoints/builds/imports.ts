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
