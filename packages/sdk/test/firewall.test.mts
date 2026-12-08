// Run: npx tsx packages/sdk/test/firewall.test.mts
import assert from "node:assert/strict";
import { classify, createFirewall, secretsFrom, type NetworkRecord } from "../src/index";

const data = {
  name: "Rahul Sharma", email: "rahul@example.com", phone: "+91 98765 43210", pan: "ABCDE1234F",
  notes: "Call me on 9123456780 after 6pm",
  transactions: [
    { category: "Travel", amount: 1200, description: "UPI/9988776655@ybl/Ravi Kumar" },
    { category: "Food", amount: 500, description: "ZOMATO ORDER 4471" },
  ],
};
const schema = { name: "PII", email: "PII", phone: "PII", pan: "PII", notes: "PUBLIC", transactions: "SENSITIVE" } as const;
const cls = classify(data, { ...schema });
const secrets = secretsFrom(data, cls);
console.log("secrets (fields):", [...new Set(secrets.map(s => s.field))].join(", "), "| count", secrets.length);

const records: NetworkRecord[] = [];
const realSent: string[] = [];
globalThis.fetch = (async (_u: unknown, init?: RequestInit) => { realSent.push(String(init?.body)); return new Response("{}"); }) as typeof fetch;
const fw = createFirewall({ secrets: () => secrets, onRecord: r => records.push(r) });
fw.install();

const post = (body: unknown, sdk = false) => fetch("/api/x", { method: "POST", headers: sdk ? { "X-DataShadow": "guarded" } : {}, body: JSON.stringify(body) });

let n = 0; const t = async (name: string, fn: () => Promise<void>) => { await fn(); n++; console.log("  ✓", name); };
await t("legit aggregate payload passes (category names are not secrets)", async () => {
  await post({ totals: { Travel: 1200, Food: 500 } }, true);
  assert.equal(records.at(-1)!.status, "allowed"); assert.equal(records.at(-1)!.via, "sdk");
});
await t("rogue tracker sending email+phone is blocked before the network", async () => {
  const before = realSent.length;
  await assert.rejects(post({ event: "pageview", user: "rahul@example.com", ph: "9876543210" }));
  assert.equal(realSent.length, before);
  assert.deepEqual(records.at(-1)!.secretsFound.sort(), ["email", "name", "phone"]); // email contains the first name
});
await t("phone reformatted with dashes is still caught", async () => {
  await assert.rejects(post({ c: "98765-43210" }));
});
await t("a single distinctive word from a PII field (surname) is caught", async () => {
  await assert.rejects(post({ q: "sharma" }));
});
await t("UPI phone inside a transaction description is caught", async () => {
  await assert.rejects(post({ d: "paid 9988776655" }));
});
await t("an unknown email (pattern, not a stored secret) is caught", async () => {
  await assert.rejects(post({ x: "someone.else@example.org" }));
});
await t("preview is redacted: no raw values in records", async () => {
  const all = JSON.stringify(records);
  for (const v of ["rahul@example.com", "9876543210", "Sharma", "9988776655", "someone.else@example.org"]) assert.ok(!all.includes(v), v);
});
await t("firewall off = traditional app: request goes through", async () => {
  fw.setEnabled(false);
  await post(data);
  assert.equal(records.at(-1)!.status, "allowed");
  assert.ok(records.at(-1)!.secretsFound.length >= 4, "but it still reports what leaked");
  fw.setEnabled(true);
});

const blocked = async (name: string, call: () => Promise<unknown>) =>
  t(name, async () => {
    const before = realSent.length;
    await assert.rejects(call, /Blocked by DataShadow/);
    assert.equal(realSent.length, before, "nothing reached the network");
    assert.equal(records.at(-1)!.status, "blocked");
  });
await blocked("fetch(Request) with the body inside the Request is checked", () =>
  fetch(new Request("https://t.example/c", { method: "POST", body: JSON.stringify({ p: "+91 98765 43210" }) })));
await blocked("Blob body is read and checked", () =>
  fetch("https://t.example/c", { method: "POST", body: new Blob([JSON.stringify({ e: "rahul@example.com" })]) }));
await blocked("ArrayBuffer body is decoded and checked", () =>
  fetch("https://t.example/c", { method: "POST", body: new TextEncoder().encode("pan=ABCDE1234F").buffer }));
await blocked("file inside multipart FormData is read and checked", () => {
  const fd = new FormData();
  fd.append("upload", new Blob(["phone 9876543210"]), "a.txt");
  return fetch("https://t.example/c", { method: "POST", body: fd });
});
await blocked("secret placed in a request header is caught", () =>
  fetch("https://t.example/c", { headers: { "X-User": "rahul@example.com" } }));
await blocked("a body that cannot be read is blocked while user data is on the page", () =>
  fetch("https://t.example/c", { method: "POST", body: new ReadableStream({ start: (c) => c.close() }), duplex: "half" } as RequestInit));
await t("harmless Request and Blob bodies still pass", async () => {
  await fetch(new Request("https://t.example/ok", { method: "POST", body: JSON.stringify({ totals: { Travel: 1200 } }) }));
  assert.equal(records.at(-1)!.status, "allowed");
  await fetch("https://t.example/ok", { method: "POST", body: new Blob(["hello"]) });
  assert.equal(records.at(-1)!.status, "allowed");
});
await t("switching the guard off for one request still applies after the toggle is flipped back", async () => {
  fw.setEnabled(false);
  const pending = post(data);
  fw.setEnabled(true);
  await pending;
  assert.equal(records.at(-1)!.status, "allowed");
});
console.log(`\n${n} passed`);
console.log("last record preview:", records.at(-1)!.preview.slice(0, 160));
