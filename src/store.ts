import type { Client } from "@libsql/client";

/**
 * Small helpers on top of the labeler's own libsql database: reading a post's
 * current label state, and persisting the Jetstream cursor next to the labels
 * so both survive restarts together.
 */
export class Store {
  #ready: Promise<void>;

  constructor(private readonly db: Client, private readonly src: string) {
    this.#ready = db
      .execute("CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
      .then(() => undefined);
  }

  /** Whether `uri` currently carries an active (non-negated) `val` label from us. */
  async isLabeled(uri: string, val: string): Promise<boolean> {
    await this.#ready;
    // The labeler's `labels` table may not exist yet on a brand-new database.
    try {
      const res = await this.db.execute({
        sql: "SELECT neg FROM labels WHERE src = ? AND uri = ? AND val = ? ORDER BY id DESC LIMIT 1",
        args: [this.src, uri, val],
      });
      const row = res.rows[0];
      return row !== undefined && !Number(row.neg);
    } catch (err) {
      if (String(err).includes("no such table")) return false;
      throw err;
    }
  }

  async getCursor(): Promise<number | undefined> {
    await this.#ready;
    const res = await this.db.execute({ sql: "SELECT value FROM app_state WHERE key = 'cursor'", args: [] });
    const v = res.rows[0]?.value;
    return v === undefined || v === null ? undefined : Number(v);
  }

  async setCursor(cursor: number): Promise<void> {
    await this.#ready;
    await this.db.execute({
      sql: "INSERT INTO app_state (key, value) VALUES ('cursor', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      args: [String(cursor)],
    });
  }
}
