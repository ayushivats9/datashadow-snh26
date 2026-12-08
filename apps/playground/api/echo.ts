// A deliberately "traditional" backend, used only for the comparison demo.
// It shows what a typical server receives when an app sends everything.
// It stores nothing and logs nothing: it just reports back what arrived.

export function handleEcho(body: unknown) {
  const text = JSON.stringify(body ?? null);
  return { status: 200, json: { received: body, bytes: new TextEncoder().encode(text).length } };
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const r = handleEcho(body);
  return Response.json(r.json, { status: r.status });
}
