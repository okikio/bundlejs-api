import type { ESBUILD } from "../../types.ts";

/** Error that carries esbuild's messages, because rolldown would keep only its text. */
export class SourceError extends Error {
  constructor(readonly messages: ESBUILD.PartialMessage[]) {
    super(messages.map(({ text }) => text).join("\n"));
  }
}
