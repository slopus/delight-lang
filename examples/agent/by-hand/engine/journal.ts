import type { DatabaseSync } from 'node:sqlite';

/** Every finished step, on disk. After a restart, work runs again from the top and finds its steps here. */
export class Journal {
  private readonly db: DatabaseSync;
  private readonly running = new Map<string, Promise<unknown>>();

  constructor(db: DatabaseSync) {
    this.db = db;
    this.db.exec('CREATE TABLE IF NOT EXISTS steps (key TEXT PRIMARY KEY, done INTEGER NOT NULL, value TEXT)');
  }

  get<T>(key: string): T | undefined {
    const row = this.db.prepare('SELECT value FROM steps WHERE key = ? AND done = 1').get(key);
    return row && (JSON.parse(row['value'] as string) as T);
  }

  set(key: string, value: unknown): void {
    this.save(key, 1, value);
  }

  list<T>(prefix: string): [string, T][] {
    const rows = this.db.prepare('SELECT key, value FROM steps WHERE done = 1 AND substr(key, 1, ?) = ? ORDER BY rowid');
    return rows.all(prefix.length, prefix).map((row) => [row['key'] as string, JSON.parse(row['value'] as string) as T]);
  }

  /**
   * Does `work` once and saves its result. Callers at the same time share it. `interrupted` says
   * that an earlier attempt began, and that nobody knows how far it got.
   */
  step<T>(key: string, work: (interrupted: boolean) => T | Promise<T>): Promise<T> {
    let result = this.running.get(key) as Promise<T> | undefined;
    if (!result) {
      result = this.once(key, work).finally(() => this.running.delete(key));
      this.running.set(key, result);
    }
    return result;
  }

  private async once<T>(key: string, work: (interrupted: boolean) => T | Promise<T>): Promise<T> {
    const row = this.db.prepare('SELECT done, value FROM steps WHERE key = ?').get(key);
    if (row?.['done']) return JSON.parse(row['value'] as string) as T;
    if (!row) this.save(key, 0, null);
    const value = await work(row !== undefined);
    this.save(key, 1, value);
    return value;
  }

  private save(key: string, done: 0 | 1, value: unknown): void {
    const sql = 'INSERT INTO steps VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET done = excluded.done, value = excluded.value';
    this.db.prepare(sql).run(key, done, JSON.stringify(value ?? null));
  }
}
