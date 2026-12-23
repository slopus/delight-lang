export interface Span {
  count: number;
  unit: 'minute' | 'hour' | 'day' | 'year';
}

export const minutes = (count: number): Span => ({ count, unit: 'minute' });
export const hours = (count: number): Span => ({ count, unit: 'hour' });
export const days = (count: number): Span => ({ count, unit: 'day' });
export const years = (count: number): Span => ({ count, unit: 'year' });

const MINUTE = 60_000;

/** Days are written `2027-03-28`, times of day `09:00`, and moments are milliseconds since 1970. */
export class Calendar {
  readonly #parts: Intl.DateTimeFormat;

  constructor(timeZone: string) {
    this.#parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  day(moment: number): string {
    return this.#local(moment).slice(0, 10);
  }

  moment(day: string, time = '00:00'): number {
    const wanted = Date.parse(`${day}T${time}Z`);
    // The offset may change between the guess and the answer, so look twice.
    const guess = wanted - this.#offset(wanted);
    return wanted - this.#offset(guess);
  }

  /** The moment a whole day is over. */
  endOf(day: string): number {
    return this.moment(shift(day, days(1)));
  }

  add(moment: number, { count, unit }: Span): number {
    if (unit === 'minute') return moment + count * MINUTE;
    if (unit === 'hour') return moment + count * 60 * MINUTE;
    const local = this.#local(moment);
    return this.moment(shift(local.slice(0, 10), { count, unit }), local.slice(11));
  }

  #offset(moment: number): number {
    return Date.parse(`${this.#local(moment)}Z`) - Math.floor(moment / 1000) * 1000;
  }

  #local(moment: number): string {
    const parts = Object.fromEntries(this.#parts.formatToParts(moment).map(({ type, value }) => [type, value]));
    return `${parts['year']}-${parts['month']}-${parts['day']}T${parts['hour']}:${parts['minute']}:${parts['second']}`;
  }
}

export function shift(day: string, { count, unit }: Span): string {
  const date = new Date(`${day}T00:00Z`);
  if (unit === 'year') date.setUTCFullYear(date.getUTCFullYear() + count);
  else date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export const before = (day: string, count: number): string => shift(day, days(-count));
