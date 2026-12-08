// Run: npx tsx packages/sdk/test/milestone.test.ts
import assert from "node:assert/strict";
import { createDataShadow, guard, DEFAULT_POLICY } from "../src/index";

const customer = {
  name: "Rahul Sharma",
  email: "rahul@example.com",
  phone: "+91 98765 43210",
  pan: "ABCDE1234F",
  notes: "Call me on 9123456780 after 6pm", // declared PUBLIC by mistake: must escalate
  transactions: [
    { category: "Food", amount: 500 },
    { category: "Travel", amount: 1200 },
    { category: "Food", amount: 300 },
  ],
};

type Insights = { totals: Record<string, number>; total: number; topCategory: string };

const categoryTotals = (txs: { category: string; amount: number }[]) =>
  txs.reduce<Record<string, number>>((acc, t) => ((acc[t.category] = (acc[t.category] ?? 0) + t.amount), acc), {});

// Fake backend: only ever sees the minimized payload.
const serverReceived: unknown[] = [];
const fakeServer = async (payload: { totals: Record<string, number> }): Promise<Insights> => {
  serverReceived.push(payload);
  const entries = Object.entries(payload.totals);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  return { totals: payload.totals, total, topCategory: entries.sort((a, b) => b[1] - a[1])[0][0] };
};

const ds = createDataShadow();

ds.registerTask<typeof customer, { totals: Record<string, number> }, Insights>({
  name: "customer-insights",
  inputs: { name: "PII", email: "PII", phone: "PII", pan: "PII", notes: "PUBLIC", transactions: "SENSITIVE" },
  payload: { totals: "AGGREGATED" },
  mode: "REMOTE_ALLOWED",
  minimize: (c) => ({ totals: categoryTotals(c.transactions) }),
  remote: fakeServer,
});

let passed = 0;
const test = async (name: string, fn: () => Promise<void> | void) => {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

(async () => {
  console.log("\nDataShadow milestone tests\n");

  await test("classifies PII and sensitive fields", () => {
    const { classification } = ds.preview("customer-insights", customer);
    const byPath = Object.fromEntries(classification.map((c) => [c.path, c]));
    for (const f of ["name", "email", "phone", "pan"]) assert.equal(byPath[f].effective, "PII");
    assert.equal(byPath.transactions.effective, "SENSITIVE");
  });

  await test("escalates a mis-declared field containing a phone number", () => {
    const notes = ds.preview("customer-insights", customer).classification.find((c) => c.path === "notes")!;
    assert.equal(notes.declared, "PUBLIC");
    assert.equal(notes.effective, "PII");
    assert.equal(notes.escalated, true);
  });

  await test("decides REMOTE with only aggregated data in the payload", () => {
    const p = ds.preview("customer-insights", customer);
    assert.equal(p.decision.location, "REMOTE");
    assert.deepEqual(p.payload, { totals: { Food: 800, Travel: 1200 } });
    assert.ok(p.bytesSent < p.bytesOriginal);
  });

  await test("server never receives name, email, phone, PAN or raw transactions", async () => {
    const r = await ds.execute<Insights>("customer-insights", customer);
    assert.equal(r.status, "done");
    assert.equal(r.result!.topCategory, "Travel");
    const sent = JSON.stringify(serverReceived);
    for (const secret of ["Rahul", "rahul@example.com", "98765", "ABCDE1234F", "transactions"]) {
      assert.ok(!sent.includes(secret), `leaked ${secret}`);
    }
  });

  await test("guard blocks a malicious minimize() that tries to sneak out the email", async () => {
    ds.registerTask({
      name: "leaky",
      inputs: { email: "PII" },
      payload: { totals: "AGGREGATED" },
      mode: "REMOTE_ALLOWED",
      minimize: (c: any) => ({ totals: 1, contact: c.email }),
      remote: fakeServer as any,
    });
    const before = serverReceived.length;
    const r = await ds.execute("leaky", customer);
    assert.equal(r.status, "blocked");
    assert.equal(serverReceived.length, before, "nothing should reach the server");
  });

  await test("guard catches PII hidden inside an allowed field (value or key)", () => {
    const asValue = guard({ totals: "rahul@example.com" }, { totals: "AGGREGATED" }, DEFAULT_POLICY);
    assert.equal(asValue.allowed, false);
    const asKey = guard({ totals: { "rahul@example.com": 5 } }, { totals: "AGGREGATED" }, DEFAULT_POLICY);
    assert.equal(asKey.allowed, false);
  });

  await test("offline: queues only the minimized payload, sends it on reconnect", async () => {
    ds.setOffline(true);
    const before = serverReceived.length;
    const r = await ds.execute<Insights>("customer-insights", customer);
    assert.equal(r.status, "queued");
    assert.equal(ds.pending, 1);
    assert.equal(serverReceived.length, before);
    ds.setOffline(false);
    await ds.flush();
    const result = await r.settled!;
    assert.equal(result.total, 2000);
    assert.equal(ds.pending, 0);
  });

  await test("LOCAL_ONLY task never touches the network", async () => {
    ds.registerTask({
      name: "risk-score",
      inputs: { pan: "PII", transactions: "SENSITIVE" },
      mode: "LOCAL_ONLY",
      local: (c: typeof customer) => c.transactions.length * 10,
    });
    const before = serverReceived.length;
    const r = await ds.execute("risk-score", customer);
    assert.equal(r.result, 30);
    assert.equal(r.bytesSent, 0);
    assert.equal(serverReceived.length, before);
  });

  await test("logs contain no raw values", () => {
    const log = JSON.stringify(ds.events);
    for (const secret of ["Rahul", "rahul@example.com", "98765", "ABCDE1234F", "9123456780"]) {
      assert.ok(!log.includes(secret), `log leaked ${secret}`);
    }
  });

  console.log(`\n${passed} passed\n`);
  console.log("Execution log:");
  for (const e of ds.events) console.log(`  [${e.kind.padEnd(10)}] ${e.task}: ${e.detail}`);
})().catch((e) => {
  console.error("\n✗ FAILED:", e.message);
  process.exit(1);
});
