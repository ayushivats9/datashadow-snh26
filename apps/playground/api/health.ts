// Healthcare scenario, remote side.
// Holds reference ranges (server-side knowledge, keyed by age band) and returns
// flags. Receives only averaged vitals and a 10-year age band: no name, no
// date of birth, no health ID, no diagnosis notes. Demo only, not medical advice.

type Row = { label: string; you: string; reference: string; verdict: "good" | "warn" | "info" };
const reply = (status: number, json: unknown) => ({ status, json });

const ALLOWED: Record<string, [number, number]> = {
  avgRestingHr: [25, 250],
  avgSystolic: [60, 260],
  avgDiastolic: [30, 160],
  avgSleepHours: [0, 24],
};
const AGE_BAND = /^(\d{2})-(\d{2})$|^(\d{2})\+$/;

const SLEEP_RANGE = (band: string): [number, number] => (band.startsWith("0") ? [9, 12] : band.startsWith("6") || band.endsWith("+") ? [7, 8] : band.startsWith("1") ? [8, 10] : [7, 9]);

export function handleHealth(body: unknown) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return reply(400, { error: "Body must be a JSON object." });
  const keys = Object.keys(body);
  const extra = keys.filter((k) => k !== "ageBand" && !(k in ALLOWED));
  if (extra.length) return reply(422, { error: `Rejected: ${extra.length} unexpected field(s). Server accepts only an age band and averaged vitals.` });

  const b = body as Record<string, unknown>;
  if (typeof b.ageBand !== "string" || !AGE_BAND.test(b.ageBand)) return reply(422, { error: "Rejected: ageBand must be a band like 30-39, not an exact age or date." });
  for (const [k, [min, max]] of Object.entries(ALLOWED)) {
    const v = b[k];
    // Range checks also stop identifiers being smuggled in as numbers (a phone number is not a heart rate).
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) return reply(422, { error: `Rejected: ${k} is missing or outside a plausible range.` });
  }
  const hr = b.avgRestingHr as number, sys = b.avgSystolic as number, dia = b.avgDiastolic as number, sleep = b.avgSleepHours as number;
  const [sMin, sMax] = SLEEP_RANGE(b.ageBand);

  const rows: Row[] = [
    { label: "Resting heart rate", you: `${hr} bpm`, reference: "60–100 bpm", verdict: hr >= 60 && hr <= 100 ? "good" : "warn" },
    { label: "Blood pressure", you: `${sys}/${dia} mmHg`, reference: "below 120/80", verdict: sys < 120 && dia < 80 ? "good" : "warn" },
    { label: "Sleep", you: `${sleep} h`, reference: `${sMin}–${sMax} h for age ${b.ageBand}`, verdict: sleep >= sMin && sleep <= sMax ? "good" : "warn" },
  ];
  const flags = rows.filter((r) => r.verdict === "warn").length;
  return reply(200, {
    headline: flags ? `${flags} reading(s) outside the reference range (demo only, not medical advice)` : "All readings within reference ranges (demo only)",
    referenceLabel: "Reference range (server data)",
    rows,
    receivedFields: keys,
    received: body, // the server reports exactly what it got (already validated as minimal)
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  const r = handleHealth(body);
  return Response.json(r.json, { status: r.status });
}
