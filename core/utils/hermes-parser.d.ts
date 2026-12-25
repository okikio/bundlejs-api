/** The package has types for Flow only. This is the part that `flow-syntax.ts` uses. */
declare module "hermes-parser" {
  export function parse(source: string, options: Readonly<Record<string, unknown>>): object;
}
