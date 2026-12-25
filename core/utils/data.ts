/** Data files that JavaScript cannot read itself. */
import { parse as parseJson5 } from "@bundle/utils/json5";
import { parse as parseJsonc } from "@std/jsonc";
import { parse as parseToml } from "@std/toml";
import { parse as parseYaml } from "@std/yaml";

const PARSERS: Readonly<Record<string, (text: string) => unknown>> = {
  json5: (text) => parseJson5(text),
  jsonc: parseJsonc,
  toml: parseToml,
  yaml: (text) => parseYaml(text),
  yml: (text) => parseYaml(text),
};

/** File types with a parser, without the dot. `type: "yaml"` in an import works too. */
export const isData = (type: string): boolean => Object.hasOwn(PARSERS, type);

/**
 * Read a data file as JSON, which both engines can bundle and tree-shake.
 *
 * A date becomes text, because JSON has no dates.
 */
export function toJson(type: string, text: string): string {
  return JSON.stringify(PARSERS[type]!(text)) ?? "null";
}
