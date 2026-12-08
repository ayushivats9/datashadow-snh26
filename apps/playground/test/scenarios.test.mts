// Run: npx tsx apps/playground/test/scenarios.test.mts
// Page-wide guard + SDK + the real server handlers, for all four scenarios.
import assert from "node:assert/strict";
import { handleInsights } from "../api/insights";
import { handleHealth } from "../api/health";
import { handleRecommend } from "../api/recommend";
import { handleEcho } from "../api/echo";
import { handleLoan } from "../api/loan";

Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
const routes: Record<string, (b: unknown) => { status: number; json: unknown }> = {
  "/api/insights": handleInsights, "/api/health": handleHealth, "/api/recommend": handleRecommend, "/api/echo": handleEcho, "/api/loan": handleLoan,
};
const wire: string[] = [];
globalThis.fetch = (async (path: string, init: { body: string }) => {
  wire.push(init.body);
  const r = routes[path.split("?")[0]](JSON.parse(init.body));
  return new Response(JSON.stringify(r.json), { status: r.status });
}) as typeof fetch;

const { ds, SCENARIOS, blankOf } = await import("../src/scenarios");
const { setActiveSecrets, networkLog } = await import("../src/privacy");
const { classify, secretsFrom } = await import("../../../packages/sdk/src/index");
const byId = (id: string) => SCENARIOS.find((s) => s.id === id)!;

let n = 0;
const t = async (name: string, fn: () => Promise<void> | void) => { await fn(); n++; console.log("  ok", name); };
const arm = (id: string, data: Record<string, unknown>) => {
  const s = byId(id);
  setActiveSecrets(secretsFrom(data, classify(data, s.config.inputs)));
  networkLog.length = 0; wire.length = 0;
};

for (const s of SCENARIOS) {
  await t(`${s.id}: sample runs, only the approved payload crosses, a rogue request is blocked`, async () => {
    arm(s.id, s.sample);
    const ok = await ds.execute<any>(s.task, s.sample);
    assert.equal(ok.status, "done");
    assert.equal(wire.length, 1);
    assert.deepEqual(Object.keys(JSON.parse(wire[0])), Object.keys(ok.payload as object));
    assert.equal((await ds.execute(s.leakTask, s.sample)).status, "blocked");
    const piiField = classify(s.sample, s.config.inputs).find((c) => c.effective === "PII" && typeof s.sample[c.path] === "string")!.path;
    const before = wire.length;
    await assert.rejects(fetch("/api/echo", { method: "POST", body: JSON.stringify({ [piiField]: s.sample[piiField] }) }));
    assert.equal(wire.length, before);
  });
  await t(`${s.id}: an empty form previews without errors and has no secrets`, () => {
    const blank = blankOf(s.sample);
    assert.doesNotThrow(() => ds.preview(s.task, blank));
    assert.deepEqual(secretsFrom(blank, classify(blank, s.config.inputs)), []);
  });
}

await t("healthcare: a child's date of birth gives the band 00-09 and the server accepts it", async () => {
  const s = byId("healthcare");
  const data = { ...s.sample, dob: "2017-02-06", vitals: [{ day: "Mon", restingHr: 56, systolic: 72, diastolic: 67, sleepHours: 0 }] };
  arm("healthcare", data);
  const r = await ds.execute<any>(s.task, data);
  assert.equal(r.status, "done");
  assert.equal(JSON.parse(wire[0]).ageBand, "00-09");
});
await t("healthcare: born 1991 gives a 30-39 style band", () => {
  const s = byId("healthcare");
  const band = (ds.preview(s.task, { ...s.sample, dob: "1991-03-14" }).payload as any).ageBand as string;
  assert.match(band, /^\d\d-\d\d$/);
});
await t("a city typed by the user cannot be sent by a script that skips the SDK", async () => {
  const s = byId("loan");
  const data = { ...s.sample, city: "Pune" };
  arm("loan", data);
  await assert.rejects(fetch("/api/echo", { method: "POST", body: JSON.stringify({ where: "Pune" }) }));
  await fetch("/api/echo", { method: "POST", body: JSON.stringify({ note: "Punekar bakery" }) });
  assert.equal(wire.length, 1, "a longer word that merely contains the city is not blocked");
});
await t("a valid PAN typed into free-text Notes escalates the field", () => {
  const s = byId("banking");
  const cls = classify({ ...s.sample, notes: "my pan is ABCDE1234F" }, s.config.inputs).find((c) => c.path === "notes")!;
  assert.equal(cls.effective, "PII");
  assert.equal(cls.escalated, true);
});
await t("an invalid PAN-like string in Notes is not escalated", () => {
  const s = byId("banking");
  const cls = classify({ ...s.sample, notes: "JKDJFNVKMV AHSH4546" }, s.config.inputs).find((c) => c.path === "notes")!;
  assert.equal(cls.escalated, false);
});
console.log(`\n${n} passed`);
