// Loan pre-eligibility, remote side.
// The lender's policy lives on the server. It accepts ONLY an income band, a loan
// band and a rounded loan-to-income ratio. It never sees a name, contact detail,
// PAN, city, or the exact income or loan amount.

type Row = { label: string; you: string; reference: string; verdict: "good" | "warn" | "info" };
const reply = (status: number, json: unknown) => ({ status, json });

const INCOME_BANDS = ["under 25k", "25k-50k", "50k-1L", "1L-2L", "2L+"];
const LOAN_BANDS = ["under 2L", "2L-5L", "5L-10L", "10L+"];
const ALLOWED = ["incomeBand", "loanBand", "loanToIncome"];

export function handleLoan(body: unknown) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return reply(400, { error: "Body must be a JSON object." });
  const keys = Object.keys(body);
  const extra = keys.filter((k) => !ALLOWED.includes(k));
  if (extra.length) return reply(422, { error: `Rejected: ${extra.length} unexpected field(s). Server accepts only incomeBand, loanBand and loanToIncome.` });

  const b = body as Record<string, unknown>;
  if (typeof b.incomeBand !== "string" || !INCOME_BANDS.includes(b.incomeBand)) return reply(422, { error: "Rejected: incomeBand must be one of the allowed bands." });
  if (typeof b.loanBand !== "string" || !LOAN_BANDS.includes(b.loanBand)) return reply(422, { error: "Rejected: loanBand must be one of the allowed bands." });
  const ratio = b.loanToIncome;
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio < 0 || ratio > 50) return reply(422, { error: "Rejected: loanToIncome must be a small number." });

  const incomeOk = INCOME_BANDS.indexOf(b.incomeBand) >= 1; // lender minimum: 25k a month
  const ratioOk = ratio <= 3;
  const verdict = incomeOk && ratioOk ? "Likely eligible" : "Needs review";
  const rows: Row[] = [
    { label: "Monthly income band", you: b.incomeBand, reference: "Lender minimum: 25k-50k", verdict: incomeOk ? "good" : "warn" },
    { label: "Loan size", you: b.loanBand, reference: "Products offered: up to 10L+", verdict: "good" },
    { label: "Loan vs annual income", you: `${ratio}x`, reference: "Lender limit: 3x", verdict: ratioOk ? "good" : "warn" },
  ];
  return reply(200, {
    headline: `${verdict} (indicative only, decided without your identity)`,
    referenceLabel: "Lender policy (server data)",
    rows,
    receivedFields: keys,
    received: body,
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  const r = handleLoan(body);
  return Response.json(r.json, { status: r.status });
}
