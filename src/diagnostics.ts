export type Severity = 'error' | 'warning';

/** 1-based line and column; columns count characters (code points). */
export interface Position {
  line: number;
  column: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Diagnostic {
  severity: Severity;
  /** Stable: a toolkit code (`syntax`, `unresolved`, ...) or one a definition gives. */
  code: string;
  message: string;
  /** The module whose definition reported it, or null for the host file. */
  module: string | null;
  /** The file it is in, relative to the compiled file's folder; null for source without a file. */
  file: string | null;
  range: Range;
}

/** A stretch of source: UTF-16 offsets into the whole file. */
export interface Span {
  start: number;
  end: number;
}

/** Converts offsets of one source text to positions. */
export class Lines {
  private readonly starts: number[] = [0];
  private readonly src: string;

  constructor(src: string) {
    this.src = src;
    for (let i = 0; i < src.length; i++) {
      if (src.charCodeAt(i) === 10) this.starts.push(i + 1);
    }
  }

  position(offset: number): Position {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    const lineStart = this.starts[lo]!;
    return { line: lo + 1, column: [...this.src.slice(lineStart, offset)].length + 1 };
  }

  range(span: Span): Range {
    return { start: this.position(span.start), end: this.position(span.end) };
  }
}

/** `; did you mean ...?` when one of `names` is nearly `name`, else nothing. */
export function didYouMean(name: string, names: Iterable<string>): string {
  const most = Math.max(1, Math.floor(name.length / 3));
  let best: string | undefined;
  let least = most + 1;
  for (const other of new Set(names)) {
    if (other === name || Math.abs(other.length - name.length) >= least) continue;
    const d = distance(name.toLowerCase(), other.toLowerCase());
    if (d < least && d < name.length) [best, least] = [other, d];
  }
  return best === undefined ? '' : `; did you mean \`${best}\`?`;
}

/** How many letters to add, drop, change or swap with the next to make `a` into `b`. */
function distance(a: string, b: string): number {
  let two: number[] = [];
  let one = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let d = Math.min(one[j]! + 1, row[j - 1]! + 1, one[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, two[j - 2]! + 1);
      row.push(d);
    }
    [two, one] = [one, row];
  }
  return one[b.length]!;
}

/** A mistake in a definition (not in the source it parses): a bug for its author. */
export class DefinitionError extends Error {}
