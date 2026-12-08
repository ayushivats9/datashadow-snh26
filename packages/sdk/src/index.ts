import { classify } from "./classifier";
import { DEFAULT_POLICY, decide, guard } from "./policy";
import type {
  Decision,
  FieldClassification,
  GuardResult,
  Policy,
  PrivacyEvent,
  TaskDefinition,
} from "./types";

export * from "./types";
export { classify, DETECTORS } from "./classifier";
export { DEFAULT_POLICY, decide, guard } from "./policy";

export interface ExecutionReport<Out = unknown> {
  task: string;
  status: "done" | "queued" | "blocked";
  result?: Out;
  /** Present when status is "queued": resolves with the remote result after reconnect. */
  settled?: Promise<Out>;
  classification: FieldClassification[];
  decision: Decision;
  guard?: GuardResult;
  /** The exact object that left (or would leave) the browser. Already minimized. */
  payload?: unknown;
  bytesOriginal: number;
  bytesSent: number;
}

interface QueuedRequest {
  task: string;
  payload: unknown; // minimized only; raw input is never queued
  resolve: (r: unknown) => void;
  reject: (e: unknown) => void;
}

export interface DataShadowOptions {
  policy?: Partial<Policy>;
  /** Field paths the user/developer approved for REVIEW-class data. */
  approvedReview?: string[];
  isOnline?: () => boolean;
}

const size = (v: unknown) => (v === undefined ? 0 : new TextEncoder().encode(JSON.stringify(v)).length);
let seq = 0;

export function createDataShadow(options: DataShadowOptions = {}) {
  const policy: Policy = { ...DEFAULT_POLICY, ...options.policy };
  const tasks = new Map<string, TaskDefinition>();
  const queue: QueuedRequest[] = [];
  const events: PrivacyEvent[] = [];
  const listeners = new Set<(e: PrivacyEvent) => void>();
  let forcedOffline = false;

  const online = () => !forcedOffline && (options.isOnline ? options.isOnline() : true);

  // Privacy-safe logger: names, classes and sizes only, never values.
  const log = (e: Omit<PrivacyEvent, "id" | "time">) => {
    const event: PrivacyEvent = { ...e, id: `ev_${++seq}`, time: Date.now() };
    events.push(event);
    listeners.forEach((l) => l(event));
  };

  async function runRemote(task: TaskDefinition, payload: unknown) {
    log({ task: task.name, kind: "sent", detail: "Minimized payload sent.", fields: Object.keys(payload as object), bytes: size(payload) });
    return task.remote!(payload);
  }

  return {
    policy,
    events,

    registerTask<In, P, Out>(task: TaskDefinition<In, P, Out>) {
      if (!task.local && !task.remote) throw new Error(`Task "${task.name}" needs a local or remote implementation.`);
      if (task.remote && !task.minimize) throw new Error(`Task "${task.name}" has a remote path but no minimize(); raw input can never be sent.`);
      tasks.set(task.name, task);
    },

    /** Dry run: shows the full plan and the exact payload without executing anything. */
    preview(name: string, input: Record<string, unknown>) {
      const task = tasks.get(name);
      if (!task) throw new Error(`Unknown task "${name}".`);
      const classification = classify(input, task.inputs);
      const decision = decide(task, policy, { online: online(), approvedReview: options.approvedReview });
      const payload = task.minimize?.(input);
      const g = payload && task.payload ? guard(payload, task.payload, policy, options.approvedReview) : undefined;
      return { classification, decision, payload, guard: g, bytesOriginal: size(input), bytesSent: decision.location === "REMOTE" ? size(payload) : 0 };
    },

    async execute<Out = unknown>(name: string, input: Record<string, unknown>): Promise<ExecutionReport<Out>> {
      const task = tasks.get(name);
      if (!task) throw new Error(`Unknown task "${name}".`);

      const classification = classify(input, task.inputs);
      const escalated = classification.filter((c) => c.escalated).map((c) => c.path);
      log({
        task: name,
        kind: "classified",
        detail: `${classification.length} fields scanned, ${classification.filter((c) => c.effective === "PII" || c.effective === "SENSITIVE").length} restricted` + (escalated.length ? `, escalated: ${escalated.join(", ")}` : ""),
        fields: classification.map((c) => `${c.path}:${c.effective}`),
      });

      let decision = decide(task, policy, { online: online(), approvedReview: options.approvedReview });
      log({ task: name, kind: "decided", detail: `${decision.location}: ${decision.reason}` });

      const base = { task: name, classification, bytesOriginal: size(input) };

      if (decision.location === "REMOTE") {
        const payload = task.minimize!(input) as Record<string, unknown>;
        const g = guard(payload, task.payload!, policy, options.approvedReview);

        if (!g.allowed) {
          log({ task: name, kind: "blocked", detail: g.violations.join(" "), fields: g.sentFields });
          if (!task.local) return { ...base, status: "blocked", decision, guard: g, payload, bytesSent: 0 };
          decision = { location: "LOCAL", reason: "Guard blocked the payload; fell back to local execution." };
        } else if (!online()) {
          log({ task: name, kind: "queued", detail: "Offline: minimized payload queued.", bytes: size(payload) });
          // Return immediately; `settled` resolves when the queue is flushed after reconnecting.
          const settled = new Promise<Out>((resolve, reject) =>
            queue.push({ task: name, payload, resolve: resolve as (r: unknown) => void, reject })
          );
          return { ...base, status: "queued", settled, decision, guard: g, payload, bytesSent: 0 };
        } else {
          const result = (await runRemote(task, payload)) as Out;
          return { ...base, status: "done", result, decision, guard: g, payload, bytesSent: size(payload) };
        }
      }

      if (!task.local) {
        return { ...base, status: "blocked", decision, bytesSent: 0 };
      }
      const result = (await task.local(input)) as Out;
      log({ task: name, kind: "local", detail: "Computed in browser. Nothing transmitted.", bytes: 0 });
      return { ...base, status: "done", result, decision, bytesSent: 0 };
    },

    setOffline(offline: boolean) {
      forcedOffline = offline;
    },

    get pending() {
      return queue.length;
    },

    /** Sends queued minimized payloads once back online. */
    async flush() {
      while (online() && queue.length) {
        const item = queue.shift()!;
        const task = tasks.get(item.task)!;
        try {
          item.resolve(await runRemote(task, item.payload));
        } catch (e) {
          log({ task: item.task, kind: "error", detail: String(e) });
          item.reject(e);
        }
      }
    },

    onEvent(listener: (e: PrivacyEvent) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type DataShadow = ReturnType<typeof createDataShadow>;
export { createFirewall, inspect, secretsFrom } from "./firewall";
export type { Firewall, NetworkRecord, Secret } from "./firewall";
