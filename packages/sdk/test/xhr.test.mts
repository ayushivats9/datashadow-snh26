// Run: npx tsx packages/sdk/test/xhr.test.mts
// Node has no XMLHttpRequest, so a small stand-in is used. It records what would reach the network.
import assert from "node:assert/strict";
import { createFirewall, type NetworkRecord } from "../src/index";

const wire: string[] = [];
class FakeXHR extends EventTarget {
  open(_m: string, _u: string | URL) {}
  setRequestHeader(_n: string, _v: string) {}
  send(body?: unknown) {
    wire.push(String(body));
  }
}
Object.assign(globalThis, { XMLHttpRequest: FakeXHR, ProgressEvent: Event });

const records: NetworkRecord[] = [];
const secrets = [{ field: "email", value: "rahul@example.com" }];
createFirewall({ secrets: () => secrets, onRecord: (r) => records.push(r) }).install();

const run = (setup: (x: XMLHttpRequest) => void, body: string) =>
  new Promise<void>((resolve) => {
    const x = new XMLHttpRequest();
    x.addEventListener("loadend", () => resolve());
    x.open("POST", "/api/track");
    setup(x);
    x.send(body);
    setTimeout(resolve, 20);
  });

let n = 0;
const t = async (name: string, fn: () => Promise<void>) => {
  await fn();
  n++;
  console.log("  ok", name);
};

await t("user email in an XHR header is blocked before sending", async () => {
  const before = wire.length;
  await run((x) => x.setRequestHeader("X-User", "rahul@example.com"), "{}");
  assert.equal(records.at(-1)!.status, "blocked");
  assert.equal(wire.length, before);
});
await t("user email in an XHR body is blocked", async () => {
  const before = wire.length;
  await run(() => {}, JSON.stringify({ e: "rahul@example.com" }));
  assert.equal(records.at(-1)!.status, "blocked");
  assert.equal(wire.length, before);
});
await t("harmless XHR with ordinary headers passes", async () => {
  await run((x) => x.setRequestHeader("Content-Type", "application/json"), JSON.stringify({ totals: 1 }));
  assert.equal(records.at(-1)!.status, "allowed");
  assert.equal(wire.length, 1);
});
console.log(`\n${n} passed`);
