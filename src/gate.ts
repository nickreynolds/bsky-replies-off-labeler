/**
 * Pure logic: given a threadgate commit from Jetstream, decide whether the
 * gated post should carry the `replies-off` label.
 *
 * Lexicon (app.bsky.feed.threadgate): `allow` is a list of rules for who may
 * reply. An empty array means nobody can reply. A missing `allow` means
 * everyone can reply (e.g. a gate that only hides replies).
 */

export const THREADGATE = "app.bsky.feed.threadgate";
export const POST = "app.bsky.feed.post";
export const LABEL = "replies-off";

export interface ThreadgateRecord {
  post?: unknown;
  allow?: unknown;
}

export type GateEvent =
  | { operation: "create" | "update"; did: string; rkey: string; record: ThreadgateRecord }
  | { operation: "delete"; did: string; rkey: string };

export interface Decision {
  /** at:// URI of the root post the threadgate applies to. */
  uri: string;
  /** true = post should be labeled, false = label should be removed (if present). */
  labeled: boolean;
}

/** A threadgate's rkey always equals its post's rkey, so the post URI can be derived. */
export function postUriFor(did: string, rkey: string): string {
  return `at://${did}/${POST}/${rkey}`;
}

export function repliesFullyDisabled(record: ThreadgateRecord): boolean {
  return Array.isArray(record.allow) && record.allow.length === 0;
}

export function decide(event: GateEvent): Decision {
  const derived = postUriFor(event.did, event.rkey);
  if (event.operation === "delete") return { uri: derived, labeled: false };

  // Trust the record's `post` only if it points at this author's post; anything
  // else is malformed and we fall back to the derived URI.
  const claimed = event.record.post;
  const uri = typeof claimed === "string" && claimed === derived ? claimed : derived;
  return { uri, labeled: repliesFullyDisabled(event.record) };
}
