import type { ESBUILD } from "../types.ts";
import { extname } from "@bundle/utils/path";
import { isData, toJson } from "./data.ts";
import { rewriteImports, type SyntaxOptions } from "./syntax.ts";

type FileType = Required<Pick<ESBUILD.OnLoadResult, "contents" | "loader">>;

/** `Deno.readFile` and the others, on top of the modules of Node. One line, so the positions in messages stay right. */
const SHIM = `import { Deno } from "@deno/shim-deno@^0.19.2";`;

/** Code that first asks whether `Deno` exists already works without it, and would choose the wrong way with it. */
const usesDeno = (code: string) => /(?<![.\w$"'`])Deno\.\w/u.test(code) && !/typeof Deno|globalThis\.Deno|["']Deno["'] in|@deno\/shim-deno/u.test(code);

/** Turn a file into something that both engines can read. Most files stay as they are. */
export function prepare(path: string, contents: string | Uint8Array, loader: ESBUILD.Loader, { shim = false, ...options }: SyntaxOptions & { readonly shim?: boolean }): FileType {
  const type = extname(path.replace(/[?#].*$/u, "")).slice(1);
  if (isData(type)) return { contents: toJson(type, toText(contents)), loader: "json" };
  if (!/^[jt]sx?$/u.test(loader)) return { contents, loader };

  const code = toText(contents);
  const rewritten = rewriteImports(shim && usesDeno(code) ? SHIM + code : code, options);
  return { contents: rewritten === code ? contents : rewritten, loader };
}

const toText = (contents: string | Uint8Array) => typeof contents === "string" ? contents : new TextDecoder().decode(contents);
