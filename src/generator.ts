// tree-sitter's parser generator, in this process: generator/ compiled to
// WebAssembly (`npm run generator`).

import { readBytes } from './assets.ts';
import { DefinitionError } from './diagnostics.ts';

interface Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  generate(input: number, len: number): number;
}

export type Generated =
  /** What goes into the grammar's `src/`, by name. */
  | { files: Record<string, string> }
  /** What is wrong, and the conflict that would solve it, when one would. */
  | { message: string; conflict: string[] | null };

let compiled: WebAssembly.Module | undefined;

/** Generates the parser of a grammar.json. */
export function generateParser(grammar: string, version: string): Generated {
  compiled ??= new WebAssembly.Module(readBytes('src/generator.wasm'));
  // An instance each: its memory goes with it, and a crash leaves nothing behind.
  const wasm = new WebAssembly.Instance(compiled).exports as unknown as Exports;
  const input = new TextEncoder().encode(JSON.stringify({ grammar, version: version.split('.').map(Number) }));
  let answer: { files: Record<string, string> } | { error: unknown; message: string };
  try {
    const at = wasm.alloc(input.length);
    new Uint8Array(wasm.memory.buffer).set(input, at);
    const out = wasm.generate(at, input.length);
    const length = new DataView(wasm.memory.buffer).getUint32(out, true);
    answer = JSON.parse(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, out + 4, length)));
  } catch (e) {
    throw new DefinitionError(`tree-sitter's generator failed: ${(e as Error).message}`);
  }
  if ('files' in answer) return answer;
  const tables = (answer.error as { BuildTables?: { Conflict?: { possible_resolutions: object[] } } } | null)?.BuildTables;
  const add = tables?.Conflict?.possible_resolutions.find((r) => 'AddConflict' in r) as
    | { AddConflict: { symbols: string[] } }
    | undefined;
  return { message: answer.message, conflict: add?.AddConflict.symbols ?? null };
}
