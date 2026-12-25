/** Libraries that change JSX before the engine reads it, and that are not Solid. */
import type { Language } from "./language.ts";
import { toBabel } from "./babel.ts";
import { extensionOf } from "./language.ts";

/** Vue passes slots and events in another way than React, so `createElement` is not enough for all of its JSX. */
const VUE = /\bfrom\s*["']vue(?:@[^/"']+)?["']/u;
const REACT = /\bfrom\s*["'](react)(?:@([^/"']+))?["']/u;

export const vueJsx: Language = {
  name: "vue-jsx",
  match({ path, code }) {
    if (!/^\.[jt]sx$/u.test(extensionOf(path)) || !VUE.test(code)) return;
    return { program: toBabel("@vue/babel-plugin-jsx@3"), options: { optimize: true }, loader: "ts" };
  },
};

/** React Compiler. It adds code that remembers values, so a project asks for it. */
export const reactCompiler: Language = {
  name: "react-compiler",
  match({ path, code }, { reactCompiler, version }) {
    if (!reactCompiler || !/^\.[jt]sx$/u.test(extensionOf(path))) return;
    const range = REACT.exec(code)?.[2] ?? version("react");
    // React 19 has the functions that the output calls. The older ones need the package `react-compiler-runtime`.
    const target = /^[\^~=v]*(17|18)(?:\.|$)/u.exec(range)?.[1] ?? "19";
    return { program: toBabel("babel-plugin-react-compiler@1"), options: { target }, loader: "tsx" };
  },
};
