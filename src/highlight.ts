// Colours: what a definition's `highlight` may say. See docs/definitions.md.

import type { Place } from './consistency.ts';
import { DefinitionError, didYouMean } from './diagnostics.ts';

/** The capture names a definition may use, the common ones of tree-sitter editors. */
export const COLOURS = [
  'attribute',
  'boolean',
  'comment',
  'comment.documentation',
  'constant',
  'constant.builtin',
  'constructor',
  'function',
  'function.builtin',
  'function.method',
  'keyword',
  'keyword.import',
  'label',
  'module',
  'number',
  'operator',
  'property',
  'punctuation.bracket',
  'punctuation.delimiter',
  'string',
  'string.escape',
  'string.special',
  'tag',
  'type',
  'type.builtin',
  'type.definition',
  'variable',
  'variable.builtin',
  'variable.member',
  'variable.parameter',
];

/** One colour, given to text that passes every test it has. */
export interface Colour {
  as: string;
  /** The text is one of these. */
  in?: string[];
  /** The text matches this regular expression. */
  matches?: string;
}

/** The colour of a rule's whole text, or of its children by number. The first that fits wins. */
export type RuleHighlight = { whole: Colour[] } | { children: Map<number, Colour[]> };

/** Reads the `highlight` section of a definition file. */
export function readHighlight(raw: unknown, place: Place): Map<string, RuleHighlight> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new DefinitionError(`${place(['highlight'])}: \`highlight\` must say which colour the names of each rule get`);
  }
  const out = new Map<string, RuleHighlight>();
  for (const [rule, value] of Object.entries(raw)) {
    const where = `${place(['highlight', rule])}: \`highlight\` of \`${rule}\``;
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      out.set(rule, { whole: colours(value, where) });
      continue;
    }
    const children = new Map<number, Colour[]>();
    for (const [key, colour] of Object.entries(value)) {
      const child = /^\$(\d+)$/.exec(key);
      if (!child) throw new DefinitionError(`${where}: \`${key}\` is not a child such as \`$1\``);
      children.set(Number(child[1]), colours(colour, `${where}, \`${key}\``));
    }
    out.set(rule, { children });
  }
  return out;
}

function colours(raw: unknown, where: string): Colour[] {
  const list = Array.isArray(raw) ? raw : [raw];
  const out = list.map((item): Colour => {
    const c = (typeof item === 'string' ? { as: item } : item) as Record<string, unknown> | null;
    if (typeof c !== 'object' || c === null || typeof c['as'] !== 'string') {
      throw new DefinitionError(`${where}: expected a colour, or \`{ in: [...], as: colour }\``);
    }
    if (!COLOURS.includes(c['as'])) {
      throw new DefinitionError(`${where}: unknown colour \`${c['as']}\`${didYouMean(c['as'], COLOURS) || `; use one of ${COLOURS.join(', ')}`}`);
    }
    const unknown = Object.keys(c).filter((k) => !['as', 'in', 'matches'].includes(k));
    if (unknown.length) throw new DefinitionError(`${where}: unknown keys ${unknown.join(', ')}`);
    if (c['in'] !== undefined && !Array.isArray(c['in'])) throw new DefinitionError(`${where}: \`in\` must be a list`);
    return {
      as: c['as'],
      ...(c['in'] === undefined ? {} : { in: (c['in'] as unknown[]).map(String) }),
      ...(c['matches'] === undefined ? {} : { matches: String(c['matches']) }),
    };
  });
  const last = out.at(-1);
  if (!last || last.in || last.matches || out.slice(0, -1).some((c) => !c.in && !c.matches)) {
    throw new DefinitionError(`${where}: end the list with a colour for the rest, and give those before it a test`);
  }
  return out;
}
