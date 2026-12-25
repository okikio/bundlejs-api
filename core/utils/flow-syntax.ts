/// <reference path="./hermes-parser.d.ts" />
import { parse } from "hermes-parser";

/** The parts of the syntax tree that this file reads. */
interface NodeType {
  readonly type: string;
  readonly range: readonly [number, number];
  readonly [field: string]: unknown;
}

const SYNTAX = { enableExperimentalComponentSyntax: true, enableExperimentalFlowMatchSyntax: true, enableEnums: true };

/** One change of the text: put `text` in the place of `start` to `end`. */
type EditType = readonly [start: number, end: number, text: string];

/** Most files have none of it, and a parse takes time. */
const hasSyntax = (source: string) => /\b(?:component|hook)\s+[\w$]+\s*[(<]|\benum\s+[\w$]+\s*(?:of\s+\w+\s*)?\{|\bmatch\s*\(/u.test(source);

/**
 * Turn the syntax that only Flow has into JavaScript: components, hooks, enums, and simple forms of `match`.
 *
 * ```js
 * component View(ref: Ref, 'data-id' as id: string = "", ...props: Props) renders Text { … }
 * function View({ ref, 'data-id': id = "", ...props }) { … }
 * ```
 *
 * `flow-remove-types` removes the types inside them, but keeps the syntax, which no engine can parse. React 19 gives `ref`
 * as a prop, so it needs nothing else. A `match` that takes objects apart stays as it is, and the engine then reports it.
 *
 * @param source The file with its types.
 * @param code The same file where spaces replace the types, so each position is the same.
 */
export function rewriteSyntax(source: string, code: string): string {
  if (!hasSyntax(source)) return code;

  const edits: EditType[] = [];
  const tree = parse(source, { ...SYNTAX, flow: "all", sourceType: "module" }) as NodeType;
  walk(tree, (node) => {
    if (node.type === "ComponentDeclaration") edits.push(...toFunction(node, code));
    // `hook useX() {}` only has another first word
    if (node.type === "HookDeclaration") edits.push([node.range[0], node.range[0] + "hook".length, "function"]);
    if (node.type === "EnumDeclaration") edits.push([...node.range, toEnum(node, source)]);
    if (node.type === "MatchExpression" && isSimple(node)) edits.push([...node.range, toConditions(node, code)]);
    if (node.type === "MatchStatement" && isSimple(node)) edits.push([...node.range, toBranches(node, code)]);
  });
  // From the end, so the positions before an edit stay right
  return edits.sort(([a], [b]) => b - a).reduce((text, [start, end, value]) => text.slice(0, start) + value + text.slice(end), code);
}

function toFunction(node: NodeType, code: string): EditType[] {
  const params = node.params as NodeType[];
  const renders = node.rendersType as NodeType | null;
  const name = node.id as NodeType;
  const open = code.indexOf("(", name.range[1]);
  const close = code.indexOf(")", params.at(-1)?.range[1] ?? open);
  return [
    [node.range[0], node.range[0] + "component".length, "function"],
    // Without props, `{}` would fail for a component that gets `undefined`
    ...params.length ? [[open + 1, open + 1, "{"], [close, close, "}"]] as const : [],
    ...renders ? [[...renders.range, ""]] as const : [],
    ...params.flatMap((param) => toProperty(param, code)),
  ];
}

/** `name as local` becomes `name: local`. */
function toProperty({ type, name, local, shorthand }: NodeType, code: string): EditType[] {
  if (type !== "ComponentParameter" || shorthand) return [];
  const start = (name as NodeType).range[1];
  const word = /^\s*as\b/u.exec(code.slice(start, (local as NodeType).range[0]));
  return word ? [[start, start + word[0].length, ":"]] : [];
}

/** The package that Metro uses too. `Mirrored` makes each value the same as its name. */
function toEnum({ id, body }: NodeType, source: string): string {
  const members = (body as NodeType).members as NodeType[];
  const text = ({ range }: NodeType) => source.slice(...range);
  const isMirrored = members.every(({ type }) => type === "EnumDefaultedMember");
  const names = members.map((member) => text(member.id as NodeType));
  const values = isMirrored
    ? `.Mirrored(${JSON.stringify(names)})`
    : `({ ${members.map(({ init }, index) => `${names[index]}: ${text(init as NodeType)}`).join(", ")} })`;
  return `const ${text(id as NodeType)} = require("flow-enums-runtime")${values};`;
}

const toPatterns = (pattern: NodeType) => (pattern.type === "MatchOrPattern" ? pattern.patterns : [pattern]) as NodeType[];

/** What a pattern compares with: a literal, or a value such as `Mode.Hidden`. */
const toValue = (pattern: NodeType) => (pattern.type === "MatchLiteralPattern" ? pattern.literal : pattern) as NodeType;

/** Only compares values. */
function isSimple({ cases }: NodeType): boolean {
  return (cases as NodeType[]).every(({ guard, pattern }) =>
    !guard && ((pattern as NodeType).type === "MatchWildcardPattern" || toPatterns(pattern as NodeType).every(({ type }) => type === "MatchLiteralPattern" || type === "MatchMemberPattern")));
}

function toConditions({ argument, cases }: NodeType, code: string): string {
  const text = ({ range }: NodeType) => code.slice(...range);
  const conditions = (cases as NodeType[]).map(({ pattern, body }) => {
    const value = `(${text(body as NodeType)})`;
    if ((pattern as NodeType).type === "MatchWildcardPattern") return value;
    return `${toPatterns(pattern as NodeType).map((item) => `value === ${text(toValue(item))}`).join(" || ")} ? ${value}`;
  });
  const isComplete = ((cases as NodeType[]).at(-1)!.pattern as NodeType).type === "MatchWildcardPattern";
  return `((value) => ${conditions.join(" : ")}${isComplete ? "" : " : undefined"})(${text(argument as NodeType)})`;
}

function toBranches({ argument, cases }: NodeType, code: string): string {
  const text = ({ range }: NodeType) => code.slice(...range);
  const branches = (cases as NodeType[]).map(({ pattern, body }) => {
    if ((pattern as NodeType).type === "MatchWildcardPattern") return text(body as NodeType);
    return `if (${toPatterns(pattern as NodeType).map((item) => `value === ${text(toValue(item))}`).join(" || ")}) ${text(body as NodeType)}`;
  });
  return `{ const value = ${text(argument as NodeType)}; ${branches.join(" else ")} }`;
}

function walk(value: unknown, visit: (node: NodeType) => void): void {
  if (Array.isArray(value)) return value.forEach((item) => walk(item, visit));
  if (typeof value !== "object" || value === null || !("type" in value)) return;
  visit(value as NodeType);
  for (const [field, child] of Object.entries(value)) if (field !== "parent" && field !== "loc") walk(child, visit);
}
