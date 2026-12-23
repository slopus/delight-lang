type One = 'text' | 'yes or no' | { choice: readonly string[] };

/** What a tool takes and gives, and what an agent reports. */
export type Shape = One | { list: One } | { optional: One };

export type Fields = Record<string, Shape>;

type ValueOfOne<S> = S extends 'text' ? string : S extends 'yes or no' ? boolean : S extends { choice: readonly (infer C)[] } ? C : never;
type ValueOf<S> = S extends { list: infer I } ? ValueOfOne<I>[] : S extends { optional: infer I } ? ValueOfOne<I> | undefined : ValueOfOne<S>;

/** The values of `F`; of any fields when it is not known which. */
export type Values<F extends Fields> = Fields extends F ? Record<string, unknown> : { [K in keyof F]: ValueOf<F[K]> };

function fits(shape: Shape, value: unknown): boolean {
  if (shape === 'text') return typeof value === 'string';
  if (shape === 'yes or no') return typeof value === 'boolean';
  if ('list' in shape) return Array.isArray(value) && value.every((item) => fits(shape.list, item));
  if ('choice' in shape) return shape.choice.includes(value as string);
  return value === undefined || fits(shape.optional, value);
}

/** What is wrong with `values`, in words a model can act on, or null. */
export function problem(fields: Fields, values: Record<string, unknown>): string | null {
  for (const [name, shape] of Object.entries(fields)) {
    if (!fits(shape, values[name])) return `\`${name}\` must be ${JSON.stringify(shape)}`;
  }
  const extra = Object.keys(values).find((name) => !(name in fields));
  return extra === undefined ? null : `\`${extra}\` is not one of ${Object.keys(fields).join(', ')}`;
}

/** Applies `change` to every text inside `value`. */
export async function mapText(value: unknown, change: (text: string) => string | Promise<string>): Promise<unknown> {
  if (typeof value === 'string') return change(value);
  if (Array.isArray(value)) return Promise.all(value.map((item) => mapText(item, change)));
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value).map(async ([key, item]) => [key, await mapText(item, change)] as const);
  return Object.fromEntries(await Promise.all(entries));
}
