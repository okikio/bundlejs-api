/**
 * Rewrite the import syntax that a bundler does not understand yet.
 *
 * Each rule turns one form into an older one with the same result. This runs before the engine parses the file, so it
 * also works on TypeScript and JSX. A file without the word is not touched.
 */

const QUOTED = String.raw`(?<quote>["'])(?<path>[^"'\n]+)\k<quote>`;

/** `import source a from "./a.wasm"`. A default import with the name `source` is something else. */
const SOURCE = new RegExp(String.raw`\bimport\s+source\s+(?!from\s*["'])(?<name>[\w$]+)\s+from\s*${QUOTED}`, "gu");
const SOURCE_CALL = new RegExp(String.raw`\bimport\s*\.\s*source\s*\(\s*${QUOTED}\s*\)`, "gu");

/** `import defer * as a from "./a.js"` */
const DEFER = /\bimport\s+defer\s+(?=\*\s*as\b)/gu;
const DEFER_CALL = /\bimport\s*\.\s*defer\s*(?=\()/gu;

/** `import { add } from "./a.wasm"` runs the module. `import url from "./a.wasm"` does not. */
const WASM = new RegExp(String.raw`(?<=\b(?:im|ex)port\s*(?:\*\s*(?:as\s+[\w$]+)?|\{[^{}]*\})\s*from\s*)(?<quote>["'])(?<path>[^"'\n?]+\.wasm)\k<quote>`, "gu");

export interface SyntaxOptions {
  /** The engine runs `import defer` itself. Without this, the module runs with the other imports. */
  readonly defer: boolean;
}

export function rewriteImports(code: string, { defer }: SyntaxOptions): string {
  if (/\bimport\s*(?:\.\s*)?source\b/u.test(code)) {
    code = code
      .replace(SOURCE, (...match) => {
        const { name, quote, path } = match.at(-1);
        return `import ${name} from ${quote}${path}?module${quote}`;
      })
      .replace(SOURCE_CALL, (...match) => {
        const { quote, path } = match.at(-1);
        return `import(${quote}${path}?module${quote}).then((found) => found.default)`;
      });
  }
  if (!defer && /\bimport\s*(?:\.\s*)?defer\b/u.test(code)) {
    code = code.replace(DEFER, "import ").replace(DEFER_CALL, "import");
  }
  if (code.includes(".wasm")) {
    code = code.replace(WASM, (...match) => {
      const { quote, path } = match.at(-1);
      return `${quote}${path}?instance${quote}`;
    });
  }
  return code;
}
