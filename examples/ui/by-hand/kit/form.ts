import { type Element, h, type Props } from './element.ts';

export type Errors<Draft> = { [K in keyof Draft]?: string | undefined };

/** What is typed into a form, from opening it until it is saved. */
export class Form<Draft extends object> {
  draft: Draft;
  busy = false;
  failed: string | null = null;
  private readonly initial: Draft;
  private readonly check: (draft: Draft) => Errors<Draft>;
  private readonly changed: () => void;
  private tried = false;

  constructor(initial: Draft, check: (draft: Draft) => Errors<Draft>, changed: () => void) {
    this.draft = initial;
    this.initial = initial;
    this.check = check;
    this.changed = changed;
  }

  get dirty(): boolean {
    return this.draft !== this.initial;
  }

  /** The props that tie a control to a field; mistakes show after the first try to save. */
  field<K extends keyof Draft>(key: K, label: string): Props {
    const error = this.tried ? this.check(this.draft)[key] : undefined;
    return {
      label,
      value: this.draft[key],
      ...(error && { error }),
      onChange: (value: Draft[K]) => {
        this.draft = { ...this.draft, [key]: value };
        this.changed();
      },
    };
  }

  /** Whether it was saved. What was typed stays when it was not. */
  async submit(save: (draft: Draft) => Promise<void>, failed: string): Promise<boolean> {
    this.tried = true;
    this.failed = null;
    if (this.busy || Object.values(this.check(this.draft)).some(Boolean)) {
      this.changed();
      return false;
    }
    this.busy = true;
    this.changed();
    try {
      await save(this.draft);
      return true;
    } catch {
      this.failed = failed;
      return false;
    } finally {
      this.busy = false;
      this.changed();
    }
  }
}

export function required(value: unknown, label: string): string | undefined {
  const missing = value === null || value === undefined || (typeof value === 'string' && !value.trim());
  return missing || (Array.isArray(value) && !value.length) ? `${label} is needed` : undefined;
}

export function atMost(value: string | unknown[], max: number, what: string): string | undefined {
  return value.length > max ? `Use at most ${max} ${what}` : undefined;
}

export function between(value: number, min: number, max: number): string | undefined {
  return value >= min && value <= max ? undefined : `Enter a number from ${min} to ${max}`;
}

export function choices(labels: Record<string, string>): { value: string; label: string }[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

export function formView(
  form: Form<any>,
  title: string,
  say: { submit: string; save: () => void; close: () => void },
  ...fields: Element[]
): Element {
  return h(
    'form',
    { label: title },
    fields,
    form.failed ? h('text', { tone: 'danger' }, form.failed) : null,
    h('button', { label: 'Cancel', onPress: say.close }),
    h('button', { label: say.submit, tone: 'accent', disabled: form.busy, onPress: say.save }),
  );
}
