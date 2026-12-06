import { Jetstream } from "@skyware/jetstream";
import { LabelerServer } from "@skyware/labeler";
import { loadConfig } from "./config.js";
import { THREADGATE, type GateEvent } from "./gate.js";
import { GateHandler, type Outcome } from "./handler.js";
import { Store } from "./store.js";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);

const config = loadConfig();
mkdirSync(dirname(config.dbPath), { recursive: true });

const server = new LabelerServer({ did: config.did, signingKey: config.signingKey, dbPath: config.dbPath });
const store = new Store(server.db, config.did);
const handler = new GateHandler(server, store);

const saved = await store.getCursor();
const cursor = saved ? saved - config.rewindSeconds * 1_000_000 : undefined;
log(cursor ? `Resuming Jetstream from cursor ${cursor} (${new Date(cursor / 1000).toISOString()})` : "No saved cursor; starting from live");

const jetstream = new Jetstream({ endpoint: config.jetstreamUrl, wantedCollections: [THREADGATE], cursor });

const stats: Record<Outcome | "errors", number> = { labeled: 0, unlabeled: 0, unchanged: 0, errors: 0 };
let lastMessageAt = Date.now();
let shuttingDown = false;

function dispatch(event: GateEvent) {
  handler.handle(event).then(
    (outcome) => {
      stats[outcome]++;
      if (outcome !== "unchanged") log(outcome, `at://${event.did}/app.bsky.feed.post/${event.rkey}`);
    },
    (err) => {
      stats.errors++;
      log("error handling event", event.operation, event.did, event.rkey, err);
    },
  );
}

const touch = () => { lastMessageAt = Date.now(); };
jetstream.on("commit", touch);
jetstream.on("account", touch);
jetstream.on("identity", touch);
jetstream.onCreate(THREADGATE, (e) =>
  dispatch({ operation: "create", did: e.did, rkey: e.commit.rkey, record: e.commit.record }),
);
jetstream.onUpdate(THREADGATE, (e) =>
  dispatch({ operation: "update", did: e.did, rkey: e.commit.rkey, record: e.commit.record }),
);
jetstream.onDelete(THREADGATE, (e) => dispatch({ operation: "delete", did: e.did, rkey: e.commit.rkey }));
jetstream.on("open", () => { lastMessageAt = Date.now(); log("Jetstream connected"); });
jetstream.on("close", () => log(shuttingDown ? "Jetstream closed" : "Jetstream disconnected; will reconnect"));
jetstream.on("error", (err) => log("Jetstream error", err));

// Persist the cursor only up to events that have actually been handled.
let lastSaved = saved;
async function saveCursor() {
  const c = jetstream.cursor;
  await handler.drain();
  if (c && c !== lastSaved) {
    await store.setCursor(c);
    lastSaved = c;
  }
}
const cursorTimer = setInterval(() => saveCursor().catch((err) => log("cursor save failed", err)), 5_000);

// partysocket reconnects on close/error, but a half-open TCP connection can sit
// silent forever. Force a reconnect if nothing arrives for a while.
const watchdog = setInterval(() => {
  const idle = (Date.now() - lastMessageAt) / 1000;
  if (idle > config.idleTimeoutSeconds) {
    log(`No Jetstream messages for ${Math.round(idle)}s; reconnecting`);
    lastMessageAt = Date.now();
    (jetstream.ws as unknown as { reconnect?: () => void } | undefined)?.reconnect?.();
  }
}, 15_000);

const statsTimer = setInterval(() => log("stats", JSON.stringify(stats)), 10 * 60_000);

server.start({ port: config.port, host: "0.0.0.0" }, (err, address) => {
  if (err) {
    log("Failed to start label server", err);
    process.exit(1);
  }
  log(`Label server listening on ${address} as ${config.did}`);
  jetstream.start();
});

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal} received; shutting down`);
  clearInterval(cursorTimer);
  clearInterval(watchdog);
  clearInterval(statsTimer);
  jetstream.close();
  await saveCursor().catch((err) => log("final cursor save failed", err));
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
