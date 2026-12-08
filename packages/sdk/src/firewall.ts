// Page-wide request guard. Wraps fetch, XMLHttpRequest and sendBeacon so code that
// bypasses the SDK (a tracker script, a careless call) is still checked.
// Each request is scanned for the user's own values and for PII patterns.
// Records keep field names and redacted previews only.
// Limits: it does not see extensions, <img>/<form> navigations or WebSockets.

import { DETECTORS, flatten } from "./classifier";
import type { FieldClassification } from "./types";

export interface Secret {
  field: string;
  value: string;
}

export interface NetworkRecord {
  id: string;
  time: number;
  method: string;
  url: string;
  bytes: number;
  status: "allowed" | "blocked";
  via: "sdk" | "direct";
  secretsFound: string[]; // field names only
  patternsFound: string[]; // detector names only
  preview: string; // redacted
}

const STOPWORDS = new Set(["contact", "please", "after", "before", "number", "address", "emergency", "call", "order", "today", "phone", "email", "where", "there", "which", "about"]);
const digitsOnly = (s: string) => s.replace(/\D/g, "");
const squash = (s: string) => s.toLowerCase().replace(/[\s\-().]/g, "");

/** Turns a classification into the list of concrete values that must never leave the device. */
export function secretsFrom(data: Record<string, unknown>, classification: FieldClassification[]): Secret[] {
  const flat = flatten(data);
  const out: Secret[] = [];
  const add = (field: string, value: string) => {
    const v = value.trim();
    if (v.length >= 3 && !out.some((s) => s.field === field && s.value === v)) out.push({ field, value: v });
  };
  const strings = (v: unknown): string[] =>
    typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];

  for (const c of classification) {
    const isPII = c.effective === "PII";
    const isFlaggedSensitive = c.effective === "SENSITIVE" && (c.detected.length > 0 || typeof flat[c.path] === "string");
    const value = flat[c.path];
    // Exact figures a user typed (income, loan amount) are secrets too.
    const isSensitiveNumber = c.effective === "SENSITIVE" && typeof value === "number" && String(Math.abs(value)).length >= 5;
    if (isSensitiveNumber) add(c.path, String(value));
    if (!isPII && !isFlaggedSensitive) continue;
    // A plain text field is secret as a whole. Inside lists/objects (transactions,
    // browsing history) only the strings that themselves look like identifiers are
    // secret, so harmless labels like "Travel" can still be sent as aggregates.
    const candidates = typeof value === "string" ? [value] : strings(value).filter((s) => DETECTORS.some((d) => d.test(s) >= 0.8));
    for (const s of candidates) {
      add(c.path, s);
      // Also protect distinctive words inside longer text (names, places, medicines).
      if (/\s/.test(s.trim())) for (const w of s.split(/[^A-Za-z]+/)) if (w.length >= 5 && !STOPWORDS.has(w.toLowerCase())) add(c.path, w);
      // And the long digit runs inside it (phone numbers written with spaces, IDs).
      for (const m of s.match(/\d[\d\s-]{6,}\d/g) ?? []) if (digitsOnly(m).length >= 8) add(c.path, m);
    }
  }
  return out;
}

/** Returns which secret fields and PII patterns appear in a piece of outgoing text. */
const wholeWord = (v: string, flags = "i") => new RegExp(`(?<![A-Za-z0-9])${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`, flags);

export function inspect(text: string, secrets: Secret[]) {
  const lower = text.toLowerCase();
  const squashed = squash(text);
  const digits = digitsOnly(text);
  const secretsFound = new Set<string>();
  for (const { field, value } of secrets) {
    const d = digitsOnly(value);
    // Short values (a city, a first name) must match as whole words so they do not fire inside other words.
    const hit =
      (value.length < 5 ? wholeWord(value).test(text) : lower.includes(value.toLowerCase())) ||
      (value.length >= 5 && squashed.includes(squash(value))) ||
      (d.length >= 8 && (digits.includes(d) || (d.length > 10 && digits.includes(d.slice(-10)))));
    if (hit) secretsFound.add(field);
  }
  const patternsFound = DETECTORS.filter((det) => det.test(text) >= 0.8).map((det) => det.name);
  return { secretsFound: [...secretsFound], patternsFound };
}

const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Masks secrets regardless of case or formatting, plus anything that looks like an identifier. */
function redact(text: string, secrets: Secret[]): string {
  let out = text;
  for (const { value } of [...secrets].sort((a, b) => b.value.length - a.value.length)) {
    out = out.replace(value.length < 5 ? wholeWord(value, "gi") : new RegExp(escapeRe(value), "gi"), "█".repeat(Math.min(value.length, 8)));
  }
  out = out
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "████@████") // any email
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, "██████████") // PAN
    .replace(/\+?\d[\d\s-]{6,}\d/g, "████████"); // any long digit run: phones, IDs, cards
  return out.length > 400 ? out.slice(0, 400) + "…" : out;
}

interface BodyRead {
  text: string;
  /** True when the body could not be read, so it could not be inspected. */
  opaque: boolean;
}

const MAX_READ = 5_000_000;
const decode = (u: Uint8Array): BodyRead => ({ text: new TextDecoder().decode(u), opaque: false });

/** Reads bodies that can be read immediately (XHR and sendBeacon need an answer right now). */
function readSync(body: unknown): BodyRead {
  if (body == null) return { text: "", opaque: false };
  if (typeof body === "string") return { text: body, opaque: false };
  if (body instanceof URLSearchParams) return { text: body.toString(), opaque: false };
  if (body instanceof ArrayBuffer) return decode(new Uint8Array(body));
  if (ArrayBuffer.isView(body)) return decode(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    let opaque = false;
    const text = [...body.entries()]
      .map(([k, v]) => {
        if (typeof v !== "string") opaque = true;
        return `${k}=${typeof v === "string" ? v : "[file]"}`;
      })
      .join("&");
    return { text, opaque };
  }
  return { text: "", opaque: true }; // Blob, stream, Document
}

/** Reads everything it can, including Blobs, files inside FormData and Request bodies. */
async function readAsync(body: unknown): Promise<BodyRead> {
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    return body.size > MAX_READ ? { text: "", opaque: true } : { text: await body.text(), opaque: false };
  }
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const parts: string[] = [];
    let opaque = false;
    for (const [k, v] of body.entries()) {
      if (typeof v === "string") parts.push(`${k}=${v}`);
      else if (v.size > MAX_READ) opaque = true;
      else parts.push(`${k}=${await v.text()}`);
    }
    return { text: parts.join("&"), opaque };
  }
  return readSync(body);
}

let seq = 0;

export function createFirewall(opts: {
  secrets: () => Secret[];
  onRecord: (r: NetworkRecord) => void;
  /** Requests carrying this header were produced by the SDK guard. */
  sdkHeader?: string;
}) {
  const sdkHeader = (opts.sdkHeader ?? "x-datashadow").toLowerCase();
  let enabled = true;
  let installed = false;
  const originals: { fetch?: typeof fetch; send?: XMLHttpRequest["send"]; open?: XMLHttpRequest["open"]; setHeader?: XMLHttpRequest["setRequestHeader"]; beacon?: Navigator["sendBeacon"] } = {};

  function check(method: string, url: string, body: string, via: "sdk" | "direct", opaque = false, active = enabled) {
    const secrets = opts.secrets();
    const { secretsFound, patternsFound } = inspect(url + "\n" + body, secrets);
    // A body we cannot read is blocked while the page holds user data, rather than assumed safe.
    if (opaque && secrets.length > 0) patternsFound.push("uninspectable_body");
    const blocked = active && (secretsFound.length > 0 || patternsFound.length > 0);
    const record: NetworkRecord = {
      id: `net_${++seq}`,
      time: Date.now(),
      method,
      url,
      bytes: new TextEncoder().encode(body).length,
      status: blocked ? "blocked" : "allowed",
      via,
      secretsFound,
      patternsFound,
      preview: redact(body, secrets),
    };
    opts.onRecord(record);
    return record;
  }

  function install() {
    if (installed) return;
    installed = true;

    originals.fetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const active = enabled; // read now: the body is read asynchronously below
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
      const headers = new Headers(init?.headers ?? (typeof input === "object" && "headers" in input ? input.headers : undefined));
      const via = headers.has(sdkHeader) ? "sdk" : "direct";
      let read: BodyRead;
      if (init?.body !== undefined) read = await readAsync(init.body);
      else if (typeof Request !== "undefined" && input instanceof Request) read = { text: await input.clone().text(), opaque: false };
      else read = { text: "", opaque: false };
      const headerText = [...headers.entries()].filter(([k]) => k !== sdkHeader).map(([k, v]) => `${k}: ${v}`).join("\n");
      const r = check(method, url, read.text + "\n" + headerText, via, read.opaque, active);
      if (r.status === "blocked") {
        throw new Error(`Blocked by DataShadow firewall: request contained ${[...r.secretsFound, ...r.patternsFound].join(", ")}`);
      }
      return originals.fetch!(input, init);
    }) as typeof fetch;

    if (typeof XMLHttpRequest !== "undefined") {
      originals.open = XMLHttpRequest.prototype.open;
      originals.send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (this: XMLHttpRequest & { __ds?: [string, string] }, method: string, url: string | URL, ...rest: unknown[]) {
        this.__ds = [method.toUpperCase(), String(url)];
        return (originals.open as (...a: unknown[]) => void).call(this, method, url, ...rest);
      } as XMLHttpRequest["open"];
      originals.setHeader = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.setRequestHeader = function (this: XMLHttpRequest & { __dsHeaders?: string[] }, name: string, value: string) {
        (this.__dsHeaders ??= []).push(`${name}: ${value}`);
        return originals.setHeader!.call(this, name, value);
      };
      XMLHttpRequest.prototype.send = function (this: XMLHttpRequest & { __ds?: [string, string]; __dsHeaders?: string[] }, body?: Document | XMLHttpRequestBodyInit | null) {
        const [method, url] = this.__ds ?? ["GET", ""];
        const read = readSync(body);
        const r = check(method, url, read.text + "\n" + (this.__dsHeaders ?? []).filter((h) => !h.toLowerCase().startsWith(sdkHeader + ":")).join("\n"), "direct", read.opaque);
        if (r.status === "blocked") {
          // Never sent. Report it to the caller like a network failure, otherwise
          // code waiting on onerror/onloadend would hang forever.
          setTimeout(() => {
            this.dispatchEvent(new ProgressEvent("error"));
            this.dispatchEvent(new ProgressEvent("loadend"));
          }, 0);
          return;
        }
        return originals.send!.call(this, body);
      };
    }

    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      originals.beacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
        const read = readSync(data);
        const r = check("BEACON", String(url), read.text, "direct", read.opaque);
        return r.status === "blocked" ? false : originals.beacon!(url, data);
      };
    }
  }

  function uninstall() {
    if (!installed) return;
    if (originals.fetch) globalThis.fetch = originals.fetch;
    if (originals.open) XMLHttpRequest.prototype.open = originals.open;
    if (originals.send) XMLHttpRequest.prototype.send = originals.send;
    if (originals.setHeader) XMLHttpRequest.prototype.setRequestHeader = originals.setHeader;
    if (originals.beacon) navigator.sendBeacon = originals.beacon;
    installed = false;
  }

  return {
    install,
    uninstall,
    get enabled() {
      return enabled;
    },
    setEnabled(v: boolean) {
      enabled = v;
    },
  };
}

export type Firewall = ReturnType<typeof createFirewall>;
