import { CLASS_RANK } from "./types";
import type { DataClass, Detection, FieldClassification, Schema } from "./types";

// ---------- Pattern detectors (Level 2) ----------
// Deterministic and explainable. Each one returns a confidence, because
// pattern matching is never perfect.

interface Detector {
  name: string;
  class: DataClass;
  test: (value: string) => number; // confidence 0..1, 0 = no match
}

const luhn = (digits: string): boolean => {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
};

export const DETECTORS: Detector[] = [
  {
    name: "email",
    class: "PII",
    test: (v) => (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(v) ? 0.99 : 0),
  },
  {
    name: "phone_in",
    class: "PII",
    test: (v) => (/(?:\+91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/.test(v) ? 0.9 : 0),
  },
  {
    name: "aadhaar",
    class: "PII",
    // Exactly 12 digits: not part of a longer digit run like a 16-digit card or ABHA ID.
    test: (v) => (/(?<!\d[\s-]?)\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}\b(?![\s-]?\d)/.test(v) ? 0.85 : 0),
  },
  {
    name: "abha_id",
    class: "PII",
    // Ayushman Bharat Health Account number: 14 digits, often written 12-3456-7890-1234
    test: (v) => (/\b\d{2}-\d{4}-\d{4}-\d{4}\b/.test(v) ? 0.95 : 0),
  },
  {
    name: "pan",
    class: "PII",
    test: (v) => (/\b[A-Z]{5}\d{4}[A-Z]\b/.test(v) ? 0.95 : 0),
  },
  {
    name: "card_number",
    class: "SENSITIVE",
    test: (v) => {
      const m = v.match(/\b(?:\d[ -]?){13,19}\b/);
      if (!m) return 0;
      return luhn(m[0].replace(/\D/g, "")) ? 0.97 : 0;
    },
  },
  {
    name: "account_number",
    class: "SENSITIVE",
    test: (v) => (/\b\d{9,18}\b/.test(v) ? 0.5 : 0), // weak signal, flagged for review
  },
];

// ---------- Helpers ----------

/** Flattens nested objects to dot paths. Arrays keep their key ("transactions"). */
export function flatten(obj: unknown, prefix = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    if (prefix) out[prefix] = obj;
    return out;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flatten(v, path));
    } else {
      out[path] = v;
    }
  }
  return out;
}

/** Collects every string/number leaf AND every object key, including inside arrays.
 *  Keys matter: { "rahul@example.com": 5 } leaks an email through a key. */
function leaves(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === "string" || typeof value === "number") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(leaves);
  if (typeof value === "object")
    return Object.entries(value as object).flatMap(([k, v]) => [k, ...leaves(v)]);
  return [];
}

export function scanValue(path: string, value: unknown, minConfidence = 0.5): Detection[] {
  const found: Detection[] = [];
  for (const leaf of leaves(value)) {
    for (const d of DETECTORS) {
      const confidence = d.test(leaf);
      if (confidence >= minConfidence && !found.some((f) => f.detector === d.name)) {
        found.push({ path, detector: d.name, class: d.class, confidence });
      }
    }
  }
  return found;
}

export const stricter = (a: DataClass, b: DataClass): DataClass =>
  CLASS_RANK[a] >= CLASS_RANK[b] ? a : b;

// ---------- Classification (Level 1 + Level 2) ----------

/**
 * Classifies every field of `data`.
 * - Declared schema is the developer's intent (Level 1).
 * - Detectors scan actual values (Level 2).
 * - The effective class is always the STRICTER of the two, so a mis-declared
 *   field ("notes": PUBLIC that contains a phone number) gets escalated.
 * - Fields with no declaration and no detection default to DERIVED (review),
 *   never PUBLIC. Unknown data is not trusted.
 */
export function classify(data: Record<string, unknown>, schema: Schema = {}): FieldClassification[] {
  const flat = flatten(data);
  return Object.entries(flat).map(([path, value]) => {
    const declared = schema[path] ?? schema[path.split(".")[0]];
    const detected = scanValue(path, [path, value]); // keys end up in the path, so scan it too
    let effective: DataClass = declared ?? "DERIVED";
    for (const d of detected) effective = stricter(effective, d.class);
    return {
      path,
      declared,
      detected,
      effective,
      escalated: declared !== undefined && effective !== declared,
    };
  });
}
