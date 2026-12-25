import type { Language } from "./language.ts";
import { extensionOf } from "./language.ts";

const PROGRAM = `
import { compile } from "@mdx-js/mdx@3";
export default async ({ path, code, options }) => ({ code: String(await compile({ path, value: code }, options)) });`;

/** The output has JSX, so it works with React, Preact and every other library that the project uses. */
export const mdx: Language = {
  name: "mdx",
  match({ path }) {
    if (extensionOf(path) !== ".mdx") return;
    return { program: PROGRAM, options: { jsx: true, outputFormat: "program" }, loader: "jsx" };
  },
};
