import { decide, LABEL, type GateEvent } from "./gate.js";
import type { Store } from "./store.js";

/** The subset of LabelerServer the handler needs; lets tests swap in a fake. */
export interface LabelSink {
  createLabel(label: { uri: string; val: string; neg?: boolean }): Promise<unknown>;
}

export type Outcome = "labeled" | "unlabeled" | "unchanged";

/**
 * Apply one threadgate event. Idempotent: replaying the same events (e.g. after
 * rewinding the cursor on restart) never emits duplicate labels or negations.
 * Events for one post are serialized so a quick create→delete can't race.
 */
export class GateHandler {
  #inflight = new Map<string, Promise<Outcome>>();

  constructor(private readonly sink: LabelSink, private readonly store: Store) {}

  handle(event: GateEvent): Promise<Outcome> {
    const { uri } = decide(event);
    const prev = this.#inflight.get(uri) ?? Promise.resolve<Outcome>("unchanged");
    const next = prev.catch(() => "unchanged" as const).then(() => this.#apply(event));
    this.#inflight.set(uri, next);
    void next.finally(() => {
      if (this.#inflight.get(uri) === next) this.#inflight.delete(uri);
    }).catch(() => {});
    return next;
  }

  /** Resolves once every queued event has been applied. */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.#inflight.values()]);
  }

  async #apply(event: GateEvent): Promise<Outcome> {
    const { uri, labeled } = decide(event);
    const current = await this.store.isLabeled(uri, LABEL);
    if (labeled === current) return "unchanged";
    await this.sink.createLabel({ uri, val: LABEL, neg: !labeled });
    return labeled ? "labeled" : "unlabeled";
  }
}
