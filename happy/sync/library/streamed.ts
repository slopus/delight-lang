// One message as it streams: what is shown, and what is still missing.

export interface Message {
  id: string;
  createdAt: number;
  content: readonly { type: string; text?: unknown }[];
}

/** Text that is added to a message. */
export interface Delta {
  blockIndex: number;
  /** How long the block was before. */
  offset: number;
  append: string;
  /** One more than the last one's. */
  seq?: number;
  /** The first of those merged into this one. */
  firstSeq?: number;
}

/** A message a conversation knows of. */
export interface Held<M> {
  /** What is shown. Null when only parts of it came, or when it was deleted. */
  message: M | null;
  /** The run that has it. Null while it waits for one. */
  runId: string | null;
  /** Set while the server does not have it yet: what it was sent with and, when it was refused, why. */
  sending: { error: string | null; args: unknown[] } | null;
  /** A settled message takes no more parts; a deleted one comes back only when created again. */
  status: 'live' | 'settled' | 'deleted';
  /** The number of the last delta in `message`; null when it came without one. */
  applied: number | null;
  /** Since when text is missing. */
  dirtySince: number | null;
  /** Deltas that came after the missing text, oldest first. */
  buffered: Delta[];
}

/** More than this wait for no whole copy; older ones go. */
const MAX_BUFFERED = 512;
/** The blocks that text streams into. */
const STREAMED = ['text', 'reasoning'];

export const unknown = <M>(runId: string | null): Held<M> => ({ message: null, runId, sending: null, status: 'live', applied: null, dirtySince: null, buffered: [] });

/** A message as it was read: one that is finished takes no more parts. */
export const received = <M>(message: M, runId: string | null, finished: boolean): Held<M> => ({ ...unknown<M>(runId), message, status: finished ? 'settled' : 'live' });

/** A whole copy replaces what is shown. What waited for it goes on from there. */
export function whole<M extends Message>(held: Held<M>, message: M, seq: number | null, now: number): Held<M> {
  const next: Held<M> = { ...held, message, applied: seq, dirtySince: null, buffered: [] };
  return held.buffered.reduce((h, delta) => append(h, delta, now), next);
}

/** The next piece of text. One already there changes nothing, and one after a gap waits. */
export function append<M extends Message>(held: Held<M>, delta: Delta, now: number): Held<M> {
  const last = delta.seq ?? null;
  if (held.applied !== null && last !== null) {
    if (last <= held.applied) return held;
    if ((delta.firstSeq ?? last) > held.applied + 1) return wait(held, delta, now);
  }
  const message = extended(held.message, delta);
  return message ? whole(held, message, last, now) : wait(held, delta, now);
}

const wait = <M>(held: Held<M>, delta: Delta, now: number): Held<M> => ({
  ...held,
  buffered: [...held.buffered, delta].slice(-MAX_BUFFERED),
  dirtySince: held.dirtySince ?? now,
});

/** `message` with the text of `delta`, or null when it does not follow what is there. */
function extended<M extends Message>(message: M | null, { blockIndex, offset, append }: Delta): M | null {
  const block = message?.content[blockIndex];
  if (!message || !block || !STREAMED.includes(block.type) || typeof block.text !== 'string') return null;
  if (offset < 0 || offset > block.text.length) return null;
  const there = block.text.slice(offset);
  if (there.startsWith(append)) return message;
  if (!append.startsWith(there)) return null;
  return { ...message, content: message.content.with(blockIndex, { ...block, text: block.text + append.slice(there.length) }) };
}
