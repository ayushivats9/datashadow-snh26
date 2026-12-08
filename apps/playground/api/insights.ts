// Banking scenario, remote side.
// The server holds data the browser does NOT have (peer spending benchmarks),
// which is why this runs remotely. It accepts ONLY the minimized payload and
// never logs or echoes request bodies. Self-contained on purpose: Vercel
// deploys each file in /api as its own function.

const PEER_AVERAGE: Record<string, number> = {
  Food: 1200, Grocery: 1500, Travel: 1300, Shopping: 1600, Bills: 2200, Health: 600, Entertainment: 700, Other: 1500,
};
const CATEGORY_NAME = /^[A-Za-z][A-Za-z &-]{0,29}$/;

type Row = { label: string; you: string; reference: string; verdict: "good" | "warn" | "info" };
const reply = (status: number, json: unknown) => ({ status, json });

export function handleInsights(body: unknown) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return reply(400, { error: "Body must be a JSON object." });
  const keys = Object.keys(body);
  const extra = keys.filter((k) => k !== "totals");
  if (extra.length) return reply(422, { error: `Rejected: ${extra.length} unexpected field(s). Server accepts only "totals".` });
  const totals = (body as { totals?: unknown }).totals;
  if (typeof totals !== "object" || totals === null || Array.isArray(totals)) return reply(422, { error: 'Rejected: "totals" must be an object.' });
  for (const [k, v] of Object.entries(totals)) {
    if (!CATEGORY_NAME.test(k)) return reply(422, { error: "Rejected: invalid category name in totals." }); // never echo it back
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 10_000_000) return reply(422, { error: "Rejected: totals must be plausible amounts." });
  }

  const entries = Object.entries(totals as Record<string, number>);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const top = entries.length ? [...entries].sort((a, b) => b[1] - a[1])[0][0] : "—";
  const rows: Row[] = entries.map(([label, you]) => {
    const peers = PEER_AVERAGE[label];
    if (!peers) return { label, you: `₹${you}`, reference: "—", verdict: "info" };
    const diff = Math.round(((you - peers) / peers) * 100);
    return { label, you: `₹${you}`, reference: `₹${peers} (${diff > 0 ? "+" : ""}${diff}%)`, verdict: diff > 0 ? "warn" : "good" };
  });
  return reply(200, {
    headline: `Total spend ₹${total} · highest category: ${top}`,
    referenceLabel: "Peer average (server data)",
    rows,
    receivedFields: keys,
    received: body, // the server reports exactly what it got (already validated as minimal)
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  const r = handleInsights(body);
  return Response.json(r.json, { status: r.status });
}
