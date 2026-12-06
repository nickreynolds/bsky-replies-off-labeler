import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, postUriFor, repliesFullyDisabled } from "../src/gate.js";

const did = "did:plc:alice";
const rkey = "3lxyz";
const uri = postUriFor(did, rkey);

test("empty allow list means replies are off", () => {
  assert.equal(repliesFullyDisabled({ allow: [] }), true);
});

test("missing allow means anyone can reply", () => {
  assert.equal(repliesFullyDisabled({}), false);
  assert.equal(repliesFullyDisabled({ allow: undefined }), false);
});

test("limited replies (followers, mentions, lists) are not labeled", () => {
  for (const rule of ["followerRule", "followingRule", "mentionRule", "listRule"]) {
    assert.equal(repliesFullyDisabled({ allow: [{ $type: `app.bsky.feed.threadgate#${rule}` }] }), false);
  }
});

test("malformed allow is not treated as replies-off", () => {
  assert.equal(repliesFullyDisabled({ allow: "nope" }), false);
  assert.equal(repliesFullyDisabled({ allow: null }), false);
});

test("create/update decide on the post URI", () => {
  assert.deepEqual(decide({ operation: "create", did, rkey, record: { post: uri, allow: [] } }), { uri, labeled: true });
  assert.deepEqual(decide({ operation: "update", did, rkey, record: { post: uri } }), { uri, labeled: false });
});

test("delete always unlabels the derived post URI", () => {
  assert.deepEqual(decide({ operation: "delete", did, rkey }), { uri, labeled: false });
});

test("a record pointing at someone else's post is ignored in favor of the derived URI", () => {
  const other = postUriFor("did:plc:mallory", rkey);
  assert.deepEqual(decide({ operation: "create", did, rkey, record: { post: other, allow: [] } }), { uri, labeled: true });
});
