// E-commerce scenario, remote side.
// Holds the product catalog (server-side data) and recommends products from
// interest counts per category. Never receives who the shopper is, where they
// live, their card, or the individual products they viewed.

type Row = { label: string; you: string; reference: string; verdict: "good" | "warn" | "info" };
const reply = (status: number, json: unknown) => ({ status, json });

const CATALOG: Record<string, string[]> = {
  Electronics: ["boAt Airdopes 141", "Mi Smart Band 8", "Anker 20W charger"],
  Books: ["Atomic Habits", "The Psychology of Money", "Ikigai"],
  Fitness: ["Yoga mat 6mm", "Resistance band set", "Steel water bottle"],
  Fashion: ["Cotton kurta", "Running shoes", "Denim jacket"],
  Home: ["LED desk lamp", "Ceramic mug set", "Bamboo organiser"],
  Grocery: ["Cold-pressed groundnut oil", "Organic jaggery", "Assam tea 500g"],
};
const CATEGORY_NAME = /^[A-Za-z][A-Za-z &-]{0,29}$/;

export function handleRecommend(body: unknown) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return reply(400, { error: "Body must be a JSON object." });
  const keys = Object.keys(body);
  const extra = keys.filter((k) => k !== "interests");
  if (extra.length) return reply(422, { error: `Rejected: ${extra.length} unexpected field(s). Server accepts only "interests".` });
  const interests = (body as { interests?: unknown }).interests;
  if (typeof interests !== "object" || interests === null || Array.isArray(interests)) return reply(422, { error: 'Rejected: "interests" must be an object.' });
  for (const [k, v] of Object.entries(interests)) {
    if (!CATEGORY_NAME.test(k)) return reply(422, { error: "Rejected: invalid category name in interests." });
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 1000) return reply(422, { error: "Rejected: interest scores must be small whole numbers." });
  }

  const ranked = Object.entries(interests as Record<string, number>).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const rows: Row[] = ranked.map(([label, score], i) => ({
    label,
    you: `interest score ${score}`,
    reference: CATALOG[label]?.[i % 3] ?? "No catalog match",
    verdict: CATALOG[label] ? "good" : "info",
  }));
  return reply(200, {
    headline: `Recommendations for your top ${ranked.length} interest(s)`,
    referenceLabel: "Recommended product (server catalog)",
    rows,
    receivedFields: keys,
    received: body, // the server reports exactly what it got (already validated as minimal)
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  const r = handleRecommend(body);
  return Response.json(r.json, { status: r.status });
}
