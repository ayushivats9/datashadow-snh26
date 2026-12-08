// Core vocabulary of DataShadow.
// Classification answers "what kind of data is this?"
// Policy answers "what are we allowed to do with it?"

export type DataClass = "PII" | "SENSITIVE" | "DERIVED" | "AGGREGATED" | "PUBLIC";

/** Strictness order: a higher number is more restricted. */
export const CLASS_RANK: Record<DataClass, number> = {
  PUBLIC: 0,
  AGGREGATED: 1,
  DERIVED: 2,
  SENSITIVE: 3,
  PII: 4,
};

export type PolicyRule = "LOCAL_ONLY" | "REVIEW" | "REMOTE_ALLOWED";
export type Policy = Record<DataClass, PolicyRule>;

export type ExecutionMode = "LOCAL_ONLY" | "REMOTE_ALLOWED" | "AUTO";
export type Location = "LOCAL" | "REMOTE";

/** Field name -> declared class. Nested fields use dot paths ("address.city"). */
export type Schema = Record<string, DataClass>;

export interface Detection {
  path: string;
  detector: string; // e.g. "email", "aadhaar"
  class: DataClass;
  confidence: number; // 0..1
}

export interface FieldClassification {
  path: string;
  declared?: DataClass;
  detected: Detection[];
  /** Final class = the strictest of declared and detected. */
  effective: DataClass;
  /** True when a detector found something stricter than the developer declared. */
  escalated: boolean;
}

export interface TaskDefinition<In = any, Payload = any, Out = any> {
  name: string;
  inputs: Schema;
  /** Classes of the fields the remote side is allowed to receive. */
  payload?: Schema;
  mode: ExecutionMode;
  /** Full computation in the browser. Receives raw input. */
  local?: (input: In) => Out | Promise<Out>;
  /** Builds the minimized representation in the browser. Raw input never leaves this function. */
  minimize?: (input: In) => Payload;
  /** Remote computation. Receives ONLY the minimized payload. */
  remote?: (payload: Payload) => Promise<Out>;
}

export interface Decision {
  location: Location;
  reason: string;
}

export interface GuardResult {
  allowed: boolean;
  violations: string[];
  sentFields: string[];
}

export interface PrivacyEvent {
  id: string;
  time: number;
  task: string;
  kind: "classified" | "decided" | "blocked" | "sent" | "queued" | "local" | "error";
  detail: string;
  // Metadata only. Never raw values.
  fields?: string[];
  bytes?: number;
}
