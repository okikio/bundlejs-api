import type { Language } from "./language.ts";
import { extensionOf } from "./language.ts";

/** The parser and the plugins that React Native uses, so new syntax such as `component` and `match` also works. */
const FLOW = `
import { transform } from "@babel/standalone@7";
import syntax from "babel-plugin-syntax-hermes-parser@0.36";
import enums from "babel-plugin-transform-flow-enums@0.0.2";
const toBase64 = (text) => btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""));
export default ({ path, code, options }) => {
  const result = transform(code, {
    filename: path, babelrc: false, configFile: false, compact: false, sourceMaps: Boolean(options.comment), sourceFileName: path,
    // React 19 gives \`ref\` as a prop
    parserOpts: { reactRuntimeTarget: "19" }, plugins: [syntax, enums, "transform-flow-strip-types"],
  });
  return { code: result.code + (result.map ? options.comment + toBase64(JSON.stringify(result.map)) : "") };
};`;

/** Not in the program: Deno finds this text in the compiler too, and then reads only the part before it. */
const COMMENT = "\n//# sourceMappingURL=data:application/json;base64,";

/** Flow only reads `@flow` in the comments before the code. */
const COMMENTS = /^\s*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)*/u;

/** Some files have no `@flow`. Neither JavaScript nor TypeScript has these forms. A type in a comment is no reason to compile. */
const SYNTAX = /^\s*(?:import\s+typeof\s+[\w${*]|(?:export\s+|declare\s+)*opaque\s+type\s+\w)|(?<!\/\*)[:<,|&?]\s*\$(?:Exact|Diff|ObjMap|Keys|Values|ReadOnly|Shape)</mu;

const isFlow = (code: string) => /@flow\b/u.test(COMMENTS.exec(code)![0]) || SYNTAX.test(code);

/** The types of Meta, as in the packages of React Native. Each engine only knows the ones of TypeScript. */
export const flow: Language = {
  name: "flow",
  match({ path, code, loader }, { sourcemap = false }) {
    // For React Native the loader of a `.js` file is `tsx`
    if (!/^\.[cm]?jsx?$/u.test(extensionOf(path)) && loader !== "js" && loader !== "jsx") return;
    // React Native leaves the comment out in some files
    if (!/\/(?:@react-native|react-native)[/@]/u.test(path) && !isFlow(code)) return;
    return { program: FLOW, options: { comment: sourcemap ? COMMENT : "" }, loader: "jsx" };
  },
};
