import type { ESBUILD } from "../types.ts";
import type { Engine } from "./engine.ts";

import { ansi } from "@bundle/utils/ansi";
import { LOGGER_ERROR, dispatchEvent } from "../configs/events.ts";

const ISSUES = "(if you are having trouble solving this issue, please create a new issue in the repo, https://github.com/okikio/bundlejs)";

/** Turn build messages into HTML for a web page, or into plain text when `color` is false. */
export async function createNotice(
  engine: Engine,
  messages: ESBUILD.PartialMessage[],
  kind: "error" | "warning" = "error",
  color = true,
): Promise<string[]> {
  const notices = await engine.format(messages, { color, kind });
  if (!color) return notices;
  // The browser drops the padding of the line number, unless the number starts a new line.
  return notices.map((notice) => ansi(notice.replace(/(\s+)(\d+)(\s+)\│/g, "\n$1$2$3│")));
}

/**
 * Log a failed build, and make the error that callers of `core` get.
 *
 * An error in the source becomes `{ msgs, messages }`: HTML for the pages of the
 * old URLs, and plain text for everyone else. Any other error is a fault in this code or its host,
 * and is returned unchanged.
 */
export async function explain(engine: Engine, error: unknown): Promise<unknown> {
  const { errors } = error as Partial<ESBUILD.BuildFailure>;
  if (!errors) return error;

  const notices = await createNotice(engine, errors, "error", false);
  dispatchEvent(LOGGER_ERROR, new Error(notices.join("\n")));
  dispatchEvent(LOGGER_ERROR, new Error((notices.length > 1 ? `${notices.length} error(s) ` : "") + ISSUES));
  return { msgs: await createNotice(engine, errors), messages: notices };
}
