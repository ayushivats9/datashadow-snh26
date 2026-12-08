// Fills a form from a small file, entirely in the browser. Accepts JSON, or lines such as
// "Full name: Asha Rao", "phone=98450 12345" or "income,85000". Nothing is uploaded.

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function parseRecordFile(text: string, current: Record<string, unknown>, labels: Record<string, string> = {}): { filled: Record<string, unknown>; count: number } {
  const wanted = new Map<string, string>();
  for (const key of Object.keys(current)) {
    if (Array.isArray(current[key])) continue;
    wanted.set(norm(key), key);
    if (labels[key]) wanted.set(norm(labels[key].replace(/\(.*\)/, "")), key);
  }
  const found: Record<string, string> = {};
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) if (v !== null && typeof v !== "object") found[k] = String(v);
  } else {
    for (const line of trimmed.split(/\r?\n/)) {
      const m = line.match(/^\s*"?([^:=,"]+?)"?\s*[:=,]\s*"?(.*?)"?\s*$/);
      if (m) found[m[1]] = m[2];
    }
  }
  const filled: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(found)) {
    const target = wanted.get(norm(k));
    if (!target) continue;
    filled[target] = typeof current[target] === "number" ? Number(String(v).replace(/[^0-9.]/g, "")) || 0 : v;
  }
  return { filled, count: Object.keys(filled).length };
}
