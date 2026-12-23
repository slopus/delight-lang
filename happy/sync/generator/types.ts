// The types of a program and of the API it uses, as TypeScript.

import type { Output } from '../../../src/index.ts';

export type Node = Record<string, any>;

const BUILTIN: Record<string, string> = { String: 'string', Int: 'number', Float: 'number', Bool: 'boolean', Date: 'string', Timestamp: 'number', Json: 'unknown', Bytes: 'Uint8Array' };

export class Types {
  /** What other blocks declare, by its dotted name. */
  private readonly api = new Map<string, Node>();
  private readonly aliases = new Map<string, Node>();
  private readonly names = new Map<string, string>();
  private readonly out: string[] = [];

  constructor(output: Output) {
    for (const block of output.blocks) {
      const ast = block.ast as any;
      if (Array.isArray(ast)) for (const d of ast) if (d.kind === 'alias') this.aliases.set(d.name, d);
      if (Array.isArray(ast)) continue;
      for (const list of [ast.types, ast.enums, ast.events, ast.endpoints]) for (const d of list) this.api.set(`${block.keyword}.${block.name}.${d.name}`, d);
    }
  }

  /** An event or an endpoint, and the block its own types are in. */
  find(name: string): { node: Node; block: string } {
    return { node: this.api.get(name)!, block: name.split('.').slice(0, 2).join('.') };
  }

  ts(t: Node, block: string | null = null): string {
    switch (t['kind']) {
      case 'nullable':
        return `${this.group(t['of'], block)} | null`;
      case 'list':
        return `${this.group(t['of'], block)}[]`;
      case 'union':
        return t['of'].map((x: Node) => this.ts(x, block)).join(' | ');
      case 'literal':
        return typeof t['value'] === 'string' ? quote(t['value']) : String(t['value']);
      case 'object':
        return `{ ${this.fields(t['fields'], block).join(' ')} }`;
      case 'named': {
        const name = t['name'] as string;
        if (name === 'Map') return `{ [key: string]: ${this.ts(t['args'][1], block)} }`;
        if (BUILTIN[name]) return BUILTIN[name];
        if (block === null && this.aliases.has(name)) return this.aliasName(name);
        return this.apiName(name.includes('.') ? name : `${block}.${name}`);
      }
    }
    throw new Error(`no type for ${t['kind']}`);
  }

  fields(fields: Node[], block: string | null): string[] {
    return fields.map((f) => `${/^\w+$/.test(f['name']) ? f['name'] : quote(f['name'])}${f['optional'] ? '?' : ''}: ${this.ts(f['type'], block)};`);
  }

  /** Every type that was used, and the program's own. */
  declarations(): string {
    const own: string[] = [];
    for (const [name, d] of this.aliases) {
      const type = this.ts(d['type']);
      if (type !== name) own.push(`export type ${name} = ${type};`);
    }
    return [...own, ...this.out].join('\n');
  }

  private group(t: Node, block: string | null): string {
    const text = this.ts(t, block);
    return ['nullable', 'union'].includes(t['kind']) ? `(${text})` : text;
  }

  private aliasName(name: string): string {
    const { type } = this.aliases.get(name) as { type: Node };
    // `type Message = api.messages.Message` is that type.
    return type['kind'] === 'named' && type['name'].includes('.') && type['name'].endsWith(`.${name}`) ? this.apiName(type['name']) : name;
  }

  private apiName(dotted: string): string {
    const known = this.names.get(dotted);
    if (known) return known;
    const [, block, short] = dotted.split('.') as [string, string, string];
    const alias = this.aliases.get(short)?.['type'];
    const taken = [...this.names.values()].includes(short) || ['Event', 'Action', 'State', 'Request', 'Context', 'Resource'].includes(short) || (alias && alias.name !== dotted);
    const name = taken ? block[0]!.toUpperCase() + block.slice(1) + short : short;
    this.names.set(dotted, name);
    const d = this.api.get(dotted)!;
    const at = this.out.push('') - 1;
    const inside = dotted.slice(0, dotted.lastIndexOf('.'));
    if (d['kind'] === 'enum') this.out[at] = `export type ${name} = ${d['members'].map((m: Node) => quote(m['value'])).join(' | ')};`;
    else if (d['alias']) this.out[at] = `export type ${name} = ${this.ts(d['alias'], inside)};`;
    else this.out[at] = `export interface ${name} {\n${this.fields(d['fields'], inside).map((f) => `  ${f}`).join('\n')}\n}`;
    return name;
  }
}

export const quote = (s: string) => `'${s.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n')}'`;
