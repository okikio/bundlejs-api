import { initWasm, Resvg } from "@resvg/resvg-wasm";

/** Draw an SVG as PNG. `scale` is the number of pixels for each point. */
export type PngType = (svg: string, scale: number) => Uint8Array<ArrayBuffer> | Promise<Uint8Array<ArrayBuffer>>;

export interface PngOptions {
  /** `@resvg/resvg-wasm/index_bg.wasm`: compiled, or its bytes on a host that can compile. */
  readonly wasm: WebAssembly.Module | BufferSource;
  /** `dejavu-fonts-ttf/ttf/DejaVuSans.ttf`. The WASM has no font, and a server often has none too. */
  readonly font: Uint8Array;
}

/**
 * Prepare the drawing of PNG files. Call it once per process, because resvg keeps one copy of its WASM.
 *
 * @example
 * ```ts
 * const png = await createPng({ wasm, font });
 * const image = await png(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>`, 2);
 * ```
 */
export async function createPng({ wasm, font }: PngOptions): Promise<PngType> {
  await initWasm(wasm);
  return (svg, scale) => {
    using resvg = disposable(new Resvg(svg, {
      fitTo: { mode: "zoom", value: scale },
      font: { fontBuffers: [font], defaultFontFamily: "DejaVu Sans", sansSerifFamily: "DejaVu Sans" },
    }));
    using image = disposable(resvg.value.render());
    return image.value.asPng() as Uint8Array<ArrayBuffer>;
  };
}

/** WASM memory is not collected, so each object has to be freed. */
const disposable = <Value extends { free(): void }>(value: Value) => ({ value, [Symbol.dispose]: () => value.free() });
