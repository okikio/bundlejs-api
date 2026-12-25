import type { FileType, Language, ProjectType, TaskType } from "./language.ts";
import { toBabel } from "./babel.ts";
import { extensionOf } from "./language.ts";

const ONE = /["'](solid-js(?:@[^/"']+)?)\/(?:web|h)["']/u;
const TWO = /["'](@solidjs\/web(?:@[^/"']+)?)["']/u;
const CORE = /["']solid-js(?:@([^/"']+))?["']/u;
const PRAGMA = /@jsxImportSource\s+(\S+)/u;

/**
 * Find the module that has the functions for templates: `solid-js/web` in Solid 1, and `@solidjs/web` in Solid 2.
 *
 * The name keeps the version that the file asks for, or the output would load a second Solid.
 */
function findModule(code: string, { jsxImportSource = "", version }: ProjectType): string | undefined {
  const source = PRAGMA.exec(code)?.[1] ?? jsxImportSource;
  const [, two] = TWO.exec(code) ?? /^(@solidjs\/web(?:@[^/]+)?)$/u.exec(source) ?? [];
  if (two) return two;
  const [, one] = ONE.exec(code) ?? [];
  if (one) return `${one}/web`;

  const range = CORE.exec(code)?.[1] ?? /^solid-js(?:@(.+))?$/u.exec(source)?.[1];
  if (!CORE.test(code) && !/^solid-js(?:@|$)/u.test(source)) return undefined;
  const isOne = /^[\^~=v]*1(?:\.|$)/u.test(range ?? version("solid-js"));
  return isOne ? `solid-js${range ? `@${range}` : ""}/web` : `@solidjs/web${range ? `@${range}` : ""}`;
}

/** Solid compiles JSX to templates, and has no `createElement`. */
export const solid: Language = {
  name: "solid",
  match({ path, code }: FileType, project): TaskType | undefined {
    const isTsrx = extensionOf(path) === ".tsrx";
    // Not `.js`: the files of Solid itself have text that looks like JSX
    if (!isTsrx && !/^\.[jt]sx$/u.test(extensionOf(path))) return;
    const moduleName = findModule(code, project) ?? (isTsrx ? "@solidjs/web" : undefined);
    if (!moduleName) return;

    const options = { generate: project.server ? "ssr" : "dom", hydratable: project.server, moduleName };
    return {
      program: moduleName.startsWith("@") ? toBabel("@solidjs/babel-plugin@2") : toBabel("babel-preset-solid@1", "presets"),
      options,
      loader: "ts",
    };
  },
};
