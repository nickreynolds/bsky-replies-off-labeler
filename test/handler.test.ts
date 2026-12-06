import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { LabelerServer } from "@skyware/labeler";
import { GateHandler } from "../src/handler.js";
import { Store } from "../src/store.js";
import { postUriFor, LABEL } from "../src/gate.js";

const DID = "did:plc:testlabeler";
const dir = mkdtempSync(join(tmpdir(), "replies-off-"));
const server = new LabelerServer({ did: DID, signingKey: randomBytes(32).toString("hex"), dbPath: join(dir, "labels.db") });
const store = new Store(server.db, DID);
const handler = new GateHandler(server, store);
let base = "";

before(async () => {
  base = await new Promise<string>((resolve, reject) =>
    server.start({ port: 0, host: "127.0.0.1" }, (err, addr) => (err ? reject(err) : resolve(addr))),
  );
});
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(dir, { recursive: true, force: true });
});

async function served(uri: string) {
  const res = await fetch(`${base}/xrpc/com.atproto.label.queryLabels?uriPatterns=${encodeURIComponent(uri)}`);
  assert.equal(res.status, 200);
  return ((await res.json()) as { labels: Array<{ uri: string; val: string; neg?: boolean; sig?: unknown }> }).labels;
}

const did = "did:plc:author";

test("labels a post when replies are turned off, and replays are no-ops", async () => {
  const rkey = "post1";
  const uri = postUriFor(did, rkey);
  const ev = { operation: "create" as const, did, rkey, record: { post: uri, allow: [] } };
  assert.equal(await handler.handle(ev), "labeled");
  assert.equal(await handler.handle(ev), "unchanged");
  assert.equal(await store.isLabeled(uri, LABEL), true);

  const labels = await served(uri);
  assert.equal(labels.length, 1);
  assert.equal(labels[0].val, LABEL);
  assert.ok(labels[0].sig, "label is signed");
});

test("ignores gates that only limit replies, and deletes of unlabeled posts", async () => {
  const rkey = "post2";
  const uri = postUriFor(did, rkey);
  const allow = [{ $type: "app.bsky.feed.threadgate#followerRule" }];
  assert.equal(await handler.handle({ operation: "create", did, rkey, record: { post: uri, allow } }), "unchanged");
  assert.equal(await handler.handle({ operation: "delete", did, rkey }), "unchanged");
  assert.deepEqual(await served(uri), []);
});

test("unlabels when the gate is relaxed or deleted", async () => {
  const rkey = "post3";
  const uri = postUriFor(did, rkey);
  assert.equal(await handler.handle({ operation: "create", did, rkey, record: { post: uri, allow: [] } }), "labeled");
  assert.equal(await handler.handle({ operation: "update", did, rkey, record: { post: uri, allow: [{ $type: "app.bsky.feed.threadgate#mentionRule" }] } }), "unlabeled");
  assert.equal(await store.isLabeled(uri, LABEL), false);
  assert.equal(await handler.handle({ operation: "update", did, rkey, record: { post: uri, allow: [] } }), "labeled");
  assert.equal(await handler.handle({ operation: "delete", did, rkey }), "unlabeled");
  assert.equal(await handler.handle({ operation: "delete", did, rkey }), "unchanged");
});

test("events for the same post fired back-to-back are applied in order", async () => {
  const rkey = "post4";
  const uri = postUriFor(did, rkey);
  const results = await Promise.all([
    handler.handle({ operation: "create", did, rkey, record: { post: uri, allow: [] } }),
    handler.handle({ operation: "create", did, rkey, record: { post: uri, allow: [] } }),
    handler.handle({ operation: "delete", did, rkey }),
  ]);
  assert.deepEqual(results, ["labeled", "unchanged", "unlabeled"]);
  assert.equal(await store.isLabeled(uri, LABEL), false);
});

test("cursor round-trips through the database", async () => {
  assert.equal(await store.getCursor(), undefined);
  await store.setCursor(1733400000000000);
  await store.setCursor(1733400000123456);
  assert.equal(await store.getCursor(), 1733400000123456);
});
