import { escape } from "@std/html/entities";

/** Average width of a character in Verdana 11px. `textLength` then fits the text exactly, in any font. */
const CHARACTER = 6.2;
const PADDING = 6;

const colors = { done: "#007ec6", pending: "#737373", failed: "#c8402a" } as const;

export interface BadgeType {
  /** Text on the left. */
  label: string;
  /** Text on the right. */
  value: string;
  state: keyof typeof colors;
}

/**
 * Draw a badge as SVG.
 *
 * The old API asks shields.io for each image. A badge is two boxes with text, so
 * this draws it here. Then a README shows a size also when shields.io is down.
 */
export function drawBadge({ label, value, state }: BadgeType): string {
  const left = box(label, 0);
  const right = box(value, left.width);
  const width = left.width + right.width;
  const title = escape(`${label}: ${value}`);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${title}">` +
    `<title>${title}</title>` +
    `<clipPath id="r"><rect width="${width}" height="20" rx="3"/></clipPath>` +
    `<g clip-path="url(#r)"><rect width="${left.width}" height="20" fill="#555"/><rect x="${left.width}" width="${right.width}" height="20" fill="${colors[state]}"/></g>` +
    `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">${left.text}${right.text}</g>` +
    `</svg>`;
}

function box(text: string, start: number): { width: number; text: string } {
  const length = Math.round([...text].length * CHARACTER);
  const width = length + 2 * PADDING;
  return { width, text: `<text x="${start + width / 2}" y="14" textLength="${length}">${escape(text)}</text>` };
}
