import type { ESBUILD } from "../types.ts";
import { extname } from "@bundle/utils/path";
import { isData, toJson } from "./data.ts";
import { rewriteImports, type SyntaxOptions } from "./syntax.ts";

type FileType = Required<Pick<ESBUILD.OnLoadResult, "contents" | "loader">>;

/** Turn a file into something that both engines can read. Most files stay as they are. */
export function prepare(path: string, contents: string | Uint8Array, loader: ESBUILD.Loader, options: SyntaxOptions): FileType {
  const type = extname(path.replace(/[?#].*$/u, "")).slice(1);
  if (isData(type)) return { contents: toJson(type, toText(contents)), loader: "json" };
  if (!/^[jt]sx?$/u.test(loader)) return { contents, loader };

  const code = toText(contents);
  const rewritten = rewriteImports(code, options);
  return { contents: rewritten === code ? contents : rewritten, loader };
}

const toText = (contents: string | Uint8Array) => typeof contents === "string" ? contents : new TextDecoder().decode(contents);
