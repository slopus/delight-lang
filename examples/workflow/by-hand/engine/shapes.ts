const checks = {
  text: (v: unknown): v is string => typeof v === 'string',
  number: (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v),
  date: (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)),
  yesNo: (v: unknown): v is boolean => typeof v === 'boolean',
  list: (v: unknown): v is string[] => Array.isArray(v) && v.every((item) => typeof item === 'string'),
};

export type Shapes = Record<string, keyof typeof checks>;
export type Given<S extends Shapes> = {
  [K in keyof S]: (typeof checks)[S[K]] extends (v: unknown) => v is infer T ? T : never;
};
export type Facts = Record<string, unknown>;

export function fits(shapes: Shapes, facts: Facts): boolean {
  return Object.entries(shapes).every(([name, shape]) => checks[shape](facts[name]));
}
