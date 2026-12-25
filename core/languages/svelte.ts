import type { Language } from "./language.ts";

/** The compiler reads TypeScript in a component, and not in a module such as `a.svelte.ts`. */
const toProgram = (version: string) => `
import { compile, compileModule } from "svelte@${version}/compiler";
import { transform } from "sucrase@3";
export default ({ path, code, options: { isModule, isTypeScript, ...options } }) => {
  const { js, css, warnings } = isModule
    ? compileModule(isTypeScript ? transform(code, { transforms: ["typescript"], disableESTransforms: true }).code : code, { filename: path, ...options })
    : compile(code, { filename: path, ...options });
  return { code: js.code, css: css?.code, warnings: warnings.map(({ message }) => message) };
};`;

export const svelte: Language = {
  name: "svelte",
  match({ path }, { server, version }) {
    const kind = /\.svelte(?<module>\.[jt]s)?(?:[?#]|$)/u.exec(path);
    if (!kind) return;
    const isModule = kind.groups!.module !== undefined;
    return { program: toProgram(version("svelte")), options: { isModule, isTypeScript: kind.groups!.module === ".ts", generate: server ? "server" : "client" }, loader: "js" };
  },
};
