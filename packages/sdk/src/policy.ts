import { classify, flatten, scanValue } from "./classifier";
import type { DataClass, Decision, FieldClassification, GuardResult, Policy, PolicyRule, Schema, TaskDefinition } from "./types";

export const DEFAULT_POLICY: Policy = {
  PII: "LOCAL_ONLY",
  SENSITIVE: "LOCAL_ONLY",
  DERIVED: "REVIEW",
  AGGREGATED: "REMOTE_ALLOWED",
  PUBLIC: "REMOTE_ALLOWED",
};

export const ruleFor = (policy: Policy, cls: DataClass): PolicyRule => policy[cls];

/**
 * Execution Decision Engine.
 * Decides LOCAL vs REMOTE for a task. Speed never overrides privacy:
 * AUTO only goes remote if every field the remote side would receive is
 * permitted by policy.
 */
export function decide(
  task: TaskDefinition,
  policy: Policy,
  ctx: { online: boolean; approvedReview?: string[] }
): Decision {
  if (task.mode === "LOCAL_ONLY") {
    return { location: "LOCAL", reason: "Task is declared LOCAL_ONLY." };
  }
  if (!task.remote || !task.minimize || !task.payload) {
    return { location: "LOCAL", reason: "No minimized remote path is registered." };
  }

  // Check every field the remote function would receive against policy.
  for (const [field, cls] of Object.entries(task.payload)) {
    const rule = ruleFor(policy, cls);
    if (rule === "LOCAL_ONLY") {
      return { location: "LOCAL", reason: `Payload field "${field}" is ${cls}, which policy keeps local.` };
    }
    if (rule === "REVIEW" && !ctx.approvedReview?.includes(field)) {
      return { location: "LOCAL", reason: `Payload field "${field}" is ${cls} and needs review approval.` };
    }
  }

  if (task.mode === "AUTO" && !task.local) {
    // Only a remote path exists; that's allowed because the payload passed policy.
    return { location: "REMOTE", reason: "Minimized payload is permitted and no local path exists." };
  }

  if (task.mode === "AUTO" && task.local) {
    // Prefer local when both exist: the data never has to leave at all.
    return { location: "LOCAL", reason: "AUTO prefers local when an equivalent local path exists." };
  }

  return { location: "REMOTE", reason: "Every payload field is permitted by policy." };
}

/**
 * Transmission Guard. Runs on the ACTUAL payload right before it is sent,
 * so a buggy or malicious `minimize()` cannot leak data:
 *  1. Allowlist: every field sent must be declared in task.payload.
 *  2. Policy: every declared class must be permitted remotely.
 *  3. Content scan: no value may match a PII/sensitive detector, whatever
 *     the developer declared.
 */
export function guard(
  payload: Record<string, unknown>,
  allowed: Schema,
  policy: Policy,
  approvedReview: string[] = []
): GuardResult {
  const violations: string[] = [];
  const flat = flatten(payload);
  const sentFields = Object.keys(flat);

  for (const path of sentFields) {
    const declared = allowed[path] ?? allowed[path.split(".")[0]];
    if (!declared) {
      violations.push(`"${path}" is not in the task's payload allowlist.`);
      continue;
    }
    const rule = ruleFor(policy, declared);
    if (rule === "LOCAL_ONLY" || (rule === "REVIEW" && !approvedReview.includes(path))) {
      violations.push(`"${path}" is ${declared}; policy rule ${rule} forbids sending it.`);
    }
    for (const d of scanValue(path, [path, flat[path]], 0.8)) {
      violations.push(`"${path}" contains a value matching ${d.detector} (${Math.round(d.confidence * 100)}% confidence).`);
    }
  }
  return { allowed: violations.length === 0, violations, sentFields };
}

export { classify };
export type { FieldClassification };
