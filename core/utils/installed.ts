import { satisfies, tryParse, tryParseRange } from "@bundle/utils/semver";

/**
 * Pick the version for a dependency, as npm does: use the copy that is already installed when the range accepts it.
 *
 * @returns The installed version, or `range` when the dependency needs another one.
 *
 * @example
 * ```ts
 * shared({ react: "19.2.0" }, "react", "^19.2.0"); // "19.2.0", one copy for react-dom and the request
 * shared({ react: "19.2.0" }, "react", "^18.0.0"); // "^18.0.0", a second copy, because the first does not fit
 * ```
 */
export function shared(installed: Readonly<Record<string, string>> | undefined, name: string, range: string): string {
  const version = installed && Object.hasOwn(installed, name) ? installed[name] : undefined;
  if (!version) return range;
  // A package that does not list the dependency has no range. It finds the installed copy in `node_modules`.
  if (range === "latest") return version;

  const accepted = tryParseRange(range);
  const parsed = tryParse(version);
  return accepted && parsed && satisfies(parsed, accepted) ? version : range;
}
