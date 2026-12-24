import { Esbuild } from "@bundle/core/engine/esbuild";
import ESBUILD_WASM_MODULE from "../../core/esbuild.wasm";

/** One engine for each isolate. Wrangler compiled its WASM, because a Worker cannot. */
export const engine = new Esbuild({ wasm: ESBUILD_WASM_MODULE });
