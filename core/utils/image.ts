/** Images for React Native. */
import { encodeBase64 } from "@std/encoding/base64";

export interface SizeType {
  readonly width: number;
  readonly height: number;
}

/** Read the size of an image from its first bytes: PNG, GIF, JPEG and WebP. */
export function readSize(bytes: Uint8Array): SizeType | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  try {
    if (text(1, 4) === "PNG") return { width: view.getUint32(16), height: view.getUint32(20) };
    if (text(0, 3) === "GIF") return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return readWebp(view, text(12, 16));
    if (view.getUint16(0) === 0xffd8) return readJpeg(view);
  } catch (error) {
    // The file ends too early
    if (!(error instanceof RangeError)) throw error;
  }
}

function readWebp(view: DataView, kind: string): SizeType | undefined {
  const uint24 = (at: number) => view.getUint16(at, true) | view.getUint8(at + 2) << 16;
  if (kind === "VP8 ") return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  if (kind === "VP8X") return { width: uint24(24) + 1, height: uint24(27) + 1 };
  if (kind === "VP8L") {
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: (bits >>> 14 & 0x3fff) + 1 };
  }
}

/** A JPEG is a list of parts, and one of them starts with the size. */
function readJpeg(view: DataView): SizeType | undefined {
  for (let at = 2; view.getUint8(at) === 0xff; at += 2 + view.getUint16(at + 2)) {
    const marker = view.getUint8(at + 1);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
  }
}

const TYPES: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

export const isImage = (extension: string): boolean => extension in TYPES;

/**
 * Write an image as a module for React Native, which `<Image source={…} />` accepts.
 *
 * Metro writes a number here, and the app finds the file by that number. A bundle has no app around it, so the image is
 * inside. The size is there because React Native draws an image without one with no height.
 */
export function toSource(extension: string, bytes: Uint8Array): string {
  return `module.exports = ${JSON.stringify({ uri: `data:${TYPES[extension]};base64,${encodeBase64(bytes)}`, ...readSize(bytes) })};`;
}
