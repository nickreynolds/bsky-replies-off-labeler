export interface Config {
  did: string;
  signingKey: string;
  port: number;
  dbPath: string;
  jetstreamUrl: string;
  /** On startup, resume this many seconds before the saved cursor (handling is idempotent). */
  rewindSeconds: number;
  /** Reconnect if Jetstream sends nothing for this long. */
  idleTimeoutSeconds: number;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  return v;
}

function int(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer, got "${raw}"`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const did = required(env, "LABELER_DID");
  if (!did.startsWith("did:")) throw new Error(`LABELER_DID must be a DID (did:plc:...), got "${did}"`);
  return {
    did,
    signingKey: required(env, "SIGNING_KEY"),
    port: int(env, "PORT", 14831),
    dbPath: env.DB_PATH?.trim() || "data/labels.db",
    jetstreamUrl: env.JETSTREAM_URL?.trim() || "wss://jetstream2.us-east.bsky.network/subscribe",
    rewindSeconds: int(env, "CURSOR_REWIND_SECONDS", 10),
    idleTimeoutSeconds: int(env, "IDLE_TIMEOUT_SECONDS", 300),
  };
}
