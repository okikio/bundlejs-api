import { parseRange as parse, type Range, tryParseRange as tryParse } from "@std/semver";

export * from "@std/semver";

/**
 * Parse a range as npm does.
 *
 * A range can have a tag as one of its choices: `>=3.0.0 || >=4.0.0 || insiders`. npm ignores such a part if the others
 * are ranges, and `@std/semver` refuses the whole text.
 */
export function parseRange(text: string): Range {
  if (!text.includes("||") || tryParse(text)) return parse(text);
  const choices = text.split("||").filter((choice) => tryParse(choice.trim()));
  // Without a choice that is a range, the error names the complete text
  return parse(choices.length ? choices.join("||") : text);
}

/** The same as {@link parseRange}, without an error for a text that is not a range. */
export function tryParseRange(text: string): Range | undefined {
  try {
    return parseRange(text);
  } catch {
    return undefined;
  }
}
