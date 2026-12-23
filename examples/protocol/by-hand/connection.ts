import { numbered, optional, raw, record, text, Unreadable, wholeNumber, yesOrNo } from './codec.ts';
import { limits } from './protocol.ts';

/** Carries frames of bytes. It may lose or reorder them, and may stop without saying so. */
export interface Link {
  send(bytes: Uint8Array): void;
  close(): void;
  onMessage: (bytes: Uint8Array) => void;
  onClose: () => void;
}

export const FRAME = {
  hello: 1,
  welcome: 2,
  signOfLife: 3,
  confirm: 4,
  seen: 5,
  goodbye: 6,
  loose: 7,
  message: 8,
  request: 9,
  answer: 10,
  part: 11,
  end: 12,
  error: 13,
  read: 14,
} as const;

/** Why one side closed the connection for good. */
export const REASON = {
  unknownMessage: 1,
  unreadable: 2,
  tooLarge: 3,
  wrongStage: 4,
  tooFast: 5,
  tooManyParts: 6,
  noCommonVersion: 7,
  timeUp: 8,
} as const;
export type Reason = (typeof REASON)[keyof typeof REASON];

const header = record({
  place: optional(1, wholeNumber),
  stage: optional(2, wholeNumber),
  number: optional(3, wholeNumber),
  body: optional(4, raw),
  request: optional(5, wholeNumber),
  session: optional(6, text(100)),
  lowestVersion: optional(7, wholeNumber),
  version: optional(8, wholeNumber),
  continued: optional(9, yesOrNo),
});
const frames = numbered(header);
export type Frame = Parameters<typeof frames.write>[0];

export const frameSize = (frame: Frame): number => frames.write(frame).length;

/** A header field that a frame of this type cannot do without. */
export function need<T>(value: T | undefined): T {
  if (value === undefined) throw new Unreadable('the header is incomplete');
  return value;
}

/** Thrown while a frame is handled when the other side broke a rule. */
export class Broken extends Error {
  readonly reason: Reason;

  constructor(reason: Reason) {
    super(`the other side broke rule ${reason}`);
    this.reason = reason;
  }
}

/** At most `count` in any `windowMs`. */
export class RateLimit {
  readonly #count: number;
  readonly #windowMs: number;
  #times: number[] = [];

  constructor(count: number, windowMs: number) {
    this.#count = count;
    this.#windowMs = windowMs;
  }

  /** How long until one more fits. */
  wait(now: number): number {
    const oldest = this.#times[this.#times.length - this.#count];
    return oldest === undefined ? 0 : Math.max(0, oldest + this.#windowMs - now);
  }

  take(now: number): void {
    this.#times.push(now);
    if (this.#times.length > this.#count) this.#times.shift();
  }
}

/** One link while it lasts: whole frames, signs of life, and noticing that nobody is there. */
export class Connection {
  onFrame: (frame: Frame) => void = () => {};
  /** The link closed or went silent; with a `reason` this side closed it for good. */
  onEnd: (reason?: Reason) => void = () => {};
  readonly #link: Link;
  #open = true;
  #alive: NodeJS.Timeout | undefined;
  #silence: NodeJS.Timeout | undefined;

  constructor(link: Link) {
    this.#link = link;
    link.onMessage = (bytes) => this.#receive(bytes);
    link.onClose = () => this.#end();
    this.#heard();
    this.#spoke();
  }

  send(frame: Frame): void {
    if (!this.#open) return;
    this.#link.send(frames.write(frame));
    this.#spoke();
  }

  /** Closes the link, without `onEnd`. */
  close(): void {
    if (!this.#open) return;
    this.#stop();
    this.#link.close();
  }

  sayGoodbye(reason: Reason): void {
    this.send({ type: FRAME.goodbye, number: reason });
    this.#end(reason);
  }

  #receive(bytes: Uint8Array): void {
    if (!this.#open) return;
    this.#heard();
    try {
      if (bytes.length > limits.messageBytes) throw new Broken(REASON.tooLarge);
      this.onFrame(frames.read(bytes));
    } catch (error) {
      if (error instanceof Broken) this.sayGoodbye(error.reason);
      else if (error instanceof Unreadable) this.sayGoodbye(REASON.unreadable);
      else throw error;
    }
  }

  #heard(): void {
    clearTimeout(this.#silence);
    this.#silence = setTimeout(() => this.#end(), limits.lostMs);
  }

  #spoke(): void {
    clearTimeout(this.#alive);
    this.#alive = setTimeout(() => this.send({ type: FRAME.signOfLife }), limits.aliveMs);
  }

  #end(reason?: Reason): void {
    if (!this.#open) return;
    this.close();
    this.onEnd(reason);
  }

  #stop(): void {
    this.#open = false;
    clearTimeout(this.#alive);
    clearTimeout(this.#silence);
  }
}
