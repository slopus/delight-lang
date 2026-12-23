export const seconds = (n: number) => n * 1000;
export const minutes = (n: number) => seconds(n * 60);
export const hours = (n: number) => minutes(n * 60);
export const days = (n: number) => hours(n * 24);

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface Retry {
  tries: number;
  waitFirst: number;
  waitAtMost?: number;
}

export async function retry<T>(clock: Clock, { tries, waitFirst, waitAtMost = Infinity }: Retry, work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === tries) throw error;
      await clock.sleep(Math.min(waitFirst * 2 ** (attempt - 1), waitAtMost));
    }
  }
}

export async function within<T>(clock: Clock, ms: number | undefined, work: Promise<T>): Promise<T> {
  if (ms === undefined) return work;
  const late = clock.sleep(ms).then(() => {
    throw new Error('it took too long');
  });
  return Promise.race([work, late]);
}
