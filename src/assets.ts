// The toolkit's own files: read from the repository, or from inside the single
// binary that scripts/binary.ts builds.

import { readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

/** The repository, or a place inside the binary that only this file can read. */
export const ROOT = resolve(import.meta.dirname, '..');

export interface Embedded {
  /** Text files by their path in the repository. */
  text: Record<string, string>;
  /** Where the others can be read, by the same. */
  bytes: Record<string, string>;
}

let embedded: Embedded | undefined;

/** Called by the binary's entry before anything else. */
export function embed(assets: Embedded): void {
  embedded = assets;
}

/** Reads a text file, the toolkit's own or anyone's. */
export function readText(path: string): string {
  const own = embedded?.text[relative(ROOT, path).split(sep).join('/')];
  return own ?? readFileSync(path, 'utf8');
}

/** Reads one of the toolkit's own files, by its path in the repository. */
export function readBytes(path: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(embedded?.bytes[path] ?? join(ROOT, path)));
}

export function version(): string {
  return (JSON.parse(readText(join(ROOT, 'package.json'))) as { version: string }).version;
}
