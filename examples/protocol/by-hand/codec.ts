/** Bytes that do not mean what they should. */
export class Unreadable extends Error {}

export interface Type<T> {
  write(value: T): Uint8Array;
  read(bytes: Uint8Array): T;
}

class Reader {
  #at = 0;
  readonly #bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  get done(): boolean {
    return this.#at === this.#bytes.length;
  }

  number(): number {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = this.#bytes[this.#at++];
      if (byte === undefined) throw new Unreadable('a number is cut off');
      value += (byte & 127) * scale;
      if (!Number.isSafeInteger(value)) throw new Unreadable('a number is too large');
      if (byte < 128) return value;
    }
  }

  chunk(): Uint8Array {
    const length = this.number();
    const start = this.#at;
    this.#at += length;
    if (this.#at > this.#bytes.length) throw new Unreadable('a value is cut off');
    return this.#bytes.subarray(start, this.#at);
  }

  rest(): Uint8Array {
    return this.#bytes.subarray(this.#at);
  }
}

function numberBytes(value: number): number[] {
  const out: number[] = [];
  for (; value > 127; value = Math.floor(value / 128)) out.push((value % 128) | 128);
  return [...out, value];
}

const join = (parts: (Uint8Array | number[])[]) => Buffer.concat(parts.map((part) => Uint8Array.from(part)));
const chunk = (bytes: Uint8Array) => [numberBytes(bytes.length), bytes];

export const wholeNumber: Type<number> = {
  write(value) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${value} is not a whole number`);
    return Uint8Array.from(numberBytes(value));
  },
  read(bytes) {
    const reader = new Reader(bytes);
    const value = reader.number();
    if (!reader.done) throw new Unreadable('more than a number');
    return value;
  },
};

export const yesOrNo: Type<boolean> = {
  write: (value) => Uint8Array.of(value ? 1 : 0),
  read(bytes) {
    if (bytes.length !== 1 || bytes[0]! > 1) throw new Unreadable('neither yes nor no');
    return bytes[0] === 1;
  },
};

export const raw: Type<Uint8Array> = { write: (value) => value, read: (bytes) => bytes };

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function text(max: number): Type<string> {
  const fits = (value: string) => value.length <= max || [...value].length <= max;
  return {
    write(value) {
      if (!fits(value)) throw new RangeError(`text is longer than ${max} characters`);
      return new TextEncoder().encode(value);
    },
    read(bytes) {
      let value: string;
      try {
        value = utf8.decode(bytes);
      } catch {
        throw new Unreadable('not UTF-8');
      }
      if (!fits(value)) throw new Unreadable(`text is longer than ${max} characters`);
      return value;
    },
  };
}

export function list<T>(max: number, item: Type<T>): Type<T[]> {
  return {
    write(values) {
      if (values.length > max) throw new RangeError(`more than ${max} items`);
      return join(values.flatMap((value) => chunk(item.write(value))));
    },
    read(bytes) {
      const reader = new Reader(bytes);
      const values: T[] = [];
      while (!reader.done) {
        if (values.length === max) throw new Unreadable(`more than ${max} items`);
        values.push(item.read(reader.chunk()));
      }
      return values;
    },
  };
}

interface Field<T, Optional extends boolean = boolean> {
  number: number;
  type: Type<T>;
  optional: Optional;
}

export const field = <T>(number: number, type: Type<T>): Field<T, false> => ({ number, type, optional: false });
export const optional = <T>(number: number, type: Type<T>): Field<T, true> => ({ number, type, optional: true });

type Fields = Record<string, Field<any>>;
export type RecordOf<F extends Fields> = {
  [K in keyof F as F[K] extends Field<any, false> ? K : never]: F[K] extends Field<infer T> ? T : never;
} & {
  [K in keyof F as F[K] extends Field<any, false> ? never : K]?: F[K] extends Field<infer T> ? T : never;
};

export function record<F extends Fields>(fields: F): Type<RecordOf<F>> {
  return {
    write(value) {
      const values = value as Record<string, unknown>;
      return join(
        Object.entries(fields).flatMap(([name, { number, type }]) =>
          values[name] === undefined ? [] : [numberBytes(number), ...chunk(type.write(values[name]))],
        ),
      );
    },
    read(bytes) {
      const reader = new Reader(bytes);
      const found = new Map<number, Uint8Array>();
      while (!reader.done) found.set(reader.number(), reader.chunk());
      const value: Record<string, unknown> = {};
      for (const [name, { number, type, optional }] of Object.entries(fields)) {
        const chunk = found.get(number);
        if (chunk) value[name] = type.read(chunk);
        else if (!optional) throw new Unreadable(`\`${name}\` is missing`);
      }
      return value as RecordOf<F>;
    },
  };
}

/** A record with a number in front that says what it is. */
export function numbered<T extends object>(type: Type<T>): Type<T & { type: number }> {
  return {
    write: (value) => join([numberBytes(value.type), type.write(value)]),
    read(bytes) {
      const reader = new Reader(bytes);
      return { type: reader.number(), ...type.read(reader.rest()) };
    },
  };
}
