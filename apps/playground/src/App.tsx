import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { parseRecordFile } from "./recordfile";
import { secretsFrom, type ExecutionReport, type PrivacyEvent } from "../../../packages/sdk/src";
import { clearNetworkLog, firewall, networkLog, onNetwork, setActiveSecrets } from "./privacy";
import { blankOf, ds, rowTemplates, SCENARIOS, type ScenarioResult } from "./scenarios";
import { categorise, parseStatement, SAMPLE_STATEMENT } from "./statement";
import { countRecords, vault } from "./vault";
import { Orbit } from "./Orbit";
import { Icon, Logo, type IconName } from "./icons";

type Data = Record<string, unknown>;
type Row = Record<string, unknown>;

const isRestricted = (c: string) => c === "PII" || c === "SENSITIVE";
const isRowList = (v: unknown): v is Row[] => Array.isArray(v) && v.every((r) => r && typeof r === "object" && !Array.isArray(r));
const vkey = (id: string) => `v2:${id}`;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v ?? null)).length;

const EVENT_STYLE: Record<PrivacyEvent["kind"], string> = {
  classified: "text-sky-300",
  decided: "text-violet-300",
  local: "text-emerald-300",
  sent: "text-emerald-300",
  queued: "text-amber-300",
  blocked: "text-red-400",
  error: "text-red-400",
};


function Dots({ lit, total = 30 }: { lit: number; total?: number }) {
  return (
    <div className="glass-dots" aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < lit ? "on" : ""} />
      ))}
    </div>
  );
}

function Glass({ tone, icon, title, label, big, meta, dots, footLeft, footRight, children }: { tone: "rose" | "green" | "ink"; icon: IconName; title: string; label: string; big: string; meta: string; dots: number; footLeft: string; footRight: string; children?: ReactNode }) {
  return (
    <div className={`glass glass-${tone}`}>
      <div className="glass-head">
        <div className="glass-ring"><Icon name={icon} /></div>
        <div className="glass-title">{title}</div>
        <div className="glass-arrow"><Icon name="arrow" size={16} /></div>
      </div>
      <div className="glass-label">{label}</div>
      <div className="glass-row">
        <div className="glass-big">{big}</div>
        <div className="glass-meta">{meta}</div>
      </div>
      <Dots lit={dots} />
      {children}
      <div className="glass-foot">
        <span>{footLeft}</span>
        <span>{footRight}</span>
      </div>
    </div>
  );
}

function Action({ icon, title, desc, onClick, tone, disabled }: { icon: IconName; title: string; desc: string; onClick: () => void; tone: "green" | "rose" | "ink" | "sand"; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className={`act act-${tone} disabled:opacity-40`}>
      <span className="act-ico">
        <Icon name={icon} />
      </span>
      <span>
        <b>{title}</b>
        <small>{desc}</small>
      </span>
      <span className="act-go">
        <Icon name="arrow" size={16} />
      </span>
    </button>
  );
}

function Card({ title, children, badge }: { title: string; subtitle?: string; children: ReactNode; badge?: string }) {
  const m = title.match(/^(\d+) · (.*)$/);
  return (
    <section className="sec">
      <div className="sec-head">
        {m ? <span className="sec-num">{m[1].padStart(2, "0")}</span> : badge ? <span className="sec-badge">{badge}</span> : null}
        <div>
          <h2 className="sec-title">{m ? m[2] : title}</h2>
        </div>
      </div>
      {children}
    </section>
  );
}

function Chip({ children, tone }: { children: ReactNode; tone: string }) {
  return <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${tone}`}>{children}</span>;
}

function Json({ value, tone }: { value: unknown; tone: string }) {
  return <pre className={`max-h-72 overflow-auto rounded-lg bg-slate-950 p-3 text-xs ${tone}`}>{JSON.stringify(value, null, 2)}</pre>;
}

/** Editable table for lists like transactions, vitals or browsing history. */
function RowEditor({ rows, onChange, derive, template }: { rows: Row[]; onChange: (rows: Row[]) => void; derive?: (r: Row) => Row; template?: Row }) {
  const cols = rows.length ? Object.keys(rows[0]) : template ? Object.keys(template) : [];
  const update = (i: number, key: string, raw: string) => {
    const next = clone(rows);
    next[i][key] = typeof rows[i][key] === "number" ? Number(raw) : raw;
    if (derive) next[i] = derive(next[i]);
    onChange(next);
  };
  return (
    <div className="max-h-72 overflow-auto rounded-lg border border-slate-800">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-slate-900">
          <tr>
            {cols.map((c) => (
              <th key={c} className="px-2 py-1.5 text-left font-medium text-slate-400">
                {c}
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-800">
              {cols.map((c) => (
                <td key={c} className="px-1 py-0.5">
                  <input
                    value={String(r[c] ?? "")}
                    type={typeof r[c] === "number" ? "number" : "text"}
                    readOnly={c === "category" && !!derive}
                    onChange={(e) => update(i, c, e.target.value)}
                    className="w-full min-w-16 rounded bg-transparent px-1 py-1 text-slate-200 outline-none focus:bg-slate-800"
                  />
                </td>
              ))}
              <td className="px-1">
                <button onClick={() => onChange(rows.filter((_, j) => j !== i))} className="text-slate-500 hover:text-red-400" title="Remove row">
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {(rows.length > 0 || template) && (
        <button onClick={() => onChange([...rows, clone(rows.length ? rows[rows.length - 1] : (template as Row))])} className="w-full border-t border-slate-800 py-1.5 text-xs text-sky-300 hover:bg-slate-800">
          + Add row
        </button>
      )}
    </div>
  );
}


export default function App() {
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0].id);
  const scenario = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0];
  const [data, setData] = useState<Data>(() => blankOf(SCENARIOS[0].sample));

  const [, setTick] = useState(0);
  const [events, setEvents] = useState<PrivacyEvent[]>([...ds.events]);
  const [tab, setTab] = useState<"network" | "decisions">("network");
  const [offline, setOffline] = useState(false);
  const [firewallOn, setFirewallOn] = useState(true);
  const [pending, setPending] = useState(0);

  const [report, setReport] = useState<ExecutionReport | null>(null);
  const [result, setResult] = useState<ScenarioResult | null>(null);
  const [traditional, setTraditional] = useState<{ received: unknown; bytes: number } | null>(null);
  const [rogue, setRogue] = useState<{ status: "blocked" | "leaked"; message: string; url: string; preview: string; found: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submittedJson, setSubmittedJson] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ name: string; count: number; ms: number; requests: number } | null>(null);
  const [fileFill, setFileFill] = useState<{ name: string; count: number; ms: number; requests: number } | null>(null);
  const [auto, setAuto] = useState(true);
  const [hoverTabs, setHoverTabs] = useState(false);
  // Which scenario's data is currently loaded from the vault (null while loading).
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [vaultInfo, setVaultInfo] = useState<{ savedAt: number; bytes: number; records: number; requests: number; restored: boolean } | null>(null);

  // Live feeds from the SDK and the firewall.
  useEffect(() => {
    const offEvents = ds.onEvent(() => setEvents([...ds.events]));
    const offNet = onNetwork(() => setTick((t) => t + 1));
    const back = async () => {
      await ds.flush();
      setPending(ds.pending);
    };
    window.addEventListener("online", back);
    return () => {
      offEvents();
      offNet();
      window.removeEventListener("online", back);
    };
  }, []);

  // Load this scenario's records from the local vault (IndexedDB), or start from the sample.
  useEffect(() => {
    let cancelled = false;
    setLoadedFor(null);
    vault
      .load(vkey(scenarioId))
      .then((entry) => {
        if (cancelled) return;
        const sample = SCENARIOS.find((s) => s.id === scenarioId)?.sample ?? {};
        setData(entry ? entry.data : blankOf(sample));
        setVaultInfo(entry ? { savedAt: entry.savedAt, bytes: bytes(entry.data), records: countRecords(entry.data), requests: 0, restored: true } : null);
        setLoadedFor(scenarioId);
      })
      .catch(() => !cancelled && setLoadedFor(scenarioId)); // private mode etc.: carry on without persistence
    return () => {
      cancelled = true;
    };
  }, [scenarioId]);

  // Save every change back to the vault, and record how many network requests that caused (always 0).
  useEffect(() => {
    if (loadedFor !== scenarioId) return;
    const before = networkLog.length;
    const t = setTimeout(() => {
      vault
        .save(vkey(scenarioId), data)
        .then(() => setVaultInfo((v) => ({ savedAt: Date.now(), bytes: bytes(data), records: countRecords(data), requests: networkLog.length - before, restored: v?.restored ?? false })))
        .catch(() => undefined);
    }, 300);
    return () => clearTimeout(t);
  }, [data, scenarioId, loadedFor]);

  function loadSample() {
    setData(clone(scenario.sample));
    setUpload(null);
    setFileFill(null);
    resetOutputs();
  }

  async function deleteAllLocal() {
    await vault.clearAll().catch(() => undefined);
    setData(blankOf(scenario.sample));
    setUpload(null);
    setFileFill(null);
    setVaultInfo(null);
    resetOutputs();
  }

  // The tabs auto-play until the visitor touches the page; hovering them pauses it.
  useEffect(() => {
    const stop = () => setAuto(false);
    window.addEventListener("pointerdown", stop, { once: true });
    window.addEventListener("keydown", stop, { once: true });
    return () => {
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    };
  }, []);
  useEffect(() => {
    if (!auto || hoverTabs) return;
    const t = setTimeout(() => {
      const i = SCENARIOS.findIndex((x) => x.id === scenarioId);
      switchScenario(SCENARIOS[(i + 1) % SCENARIOS.length].id);
    }, 6500);
    return () => clearTimeout(t);
  }, [auto, hoverTabs, scenarioId]);

  const plan = useMemo(() => {
    try {
      return ds.preview(scenario.task, data);
    } catch {
      return null;
    }
  }, [data, scenario.task]);

  // Tell the firewall exactly which values belong to this user right now.
  const secrets = useMemo(() => (plan ? secretsFrom(data, plan.classification) : []), [data, plan]);
  useEffect(() => setActiveSecrets(secrets), [secrets]);

  const records = [...networkLog].reverse();
  const leakedFields = networkLog.filter((r) => r.status === "allowed").reduce((n, r) => n + r.secretsFound.length, 0);
  const blockedCount = networkLog.filter((r) => r.status === "blocked").length;
  const kept = plan && plan.bytesOriginal ? Math.round((1 - bytes(plan.payload) / plan.bytesOriginal) * 100) : 0;
  const restrictedCount = plan?.classification.filter((c) => isRestricted(c.effective)).length ?? 0;
  const piiStrings = plan?.classification.filter((c) => c.effective === "PII" && typeof data[c.path] === "string").map((c) => c.path) ?? [];

  function resetOutputs() {
    setSubmittedJson(null);
    setReport(null);
    setResult(null);
    setTraditional(null);
    setRogue(null);
    setError(null);
  }

  function switchScenario(id: string) {
    const next = SCENARIOS.find((s) => s.id === id);
    if (!next) return;
    setScenarioId(id); // the vault effect loads this scenario's saved data
    setUpload(null);
    setFileFill(null);
    resetOutputs();
  }

  function setField(key: string, value: unknown) {
    setData((d) => ({ ...d, [key]: value }));
  }

  async function loadStatement(text: string, name: string) {
    setError(null);
    const before = networkLog.length;
    const t0 = performance.now();
    try {
      const transactions = parseStatement(text);
      const ms = Math.max(1, Math.round(performance.now() - t0));
      setField("transactions", transactions);
      setUpload({ name, count: transactions.length, ms, requests: networkLog.length - before });
      resetOutputs();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function fillFromFile(text: string, name: string) {
    setError(null);
    const before = networkLog.length;
    const t0 = performance.now();
    try {
      const { filled, count } = parseRecordFile(text, data, scenario.labels);
      if (count === 0) throw new Error("No matching fields found in that file.");
      setData((d) => ({ ...d, ...filled }));
      setFileFill({ name, count, ms: Math.max(1, Math.round(performance.now() - t0)), requests: networkLog.length - before });
      resetOutputs();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function downloadSample() {
    const url = URL.createObjectURL(new Blob([SAMPLE_STATEMENT], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "sample-bank-statement.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function runDataShadow(kind: "main" | "leak") {
    setError(null);
    if (kind === "main") {
      setResult(null);
      setSubmittedJson(JSON.stringify(data));
    }
    try {
      const r = await ds.execute<ScenarioResult>(kind === "main" ? scenario.task : scenario.leakTask, data);
      setReport(r);
      setPending(ds.pending);
      if (r.status === "done" && kind === "main") setResult(r.result ?? null);
      if (r.status === "queued") {
        r.settled
          ?.then((res) => {
            setResult(res);
            setPending(ds.pending);
          })
          .catch((e) => setError(String(e)));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** What a normal app does: POST the whole profile. The firewall is switched off for this one request. */
  async function sendTraditional() {
    setError(null);
    const was = firewall.enabled;
    firewall.setEnabled(false);
    const req = fetch("/api/echo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    firewall.setEnabled(was);
    try {
      const j = await (await req).json();
      setTraditional({ received: j.received, bytes: j.bytes });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** A third-party tracker that ignores the SDK and calls fetch() directly. */
  async function runRogueScript() {
    const stolen = Object.fromEntries(piiStrings.slice(0, 3).map((k) => [k, data[k]]));
    try {
      await fetch("/api/echo?source=analytics-tracker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "page_view", ...stolen }),
      });
      const rec = networkLog[networkLog.length - 1];
      setRogue({ status: "leaked", message: `The tracker sent ${Object.keys(stolen).join(", ")} to its server, because the request guard is off.`, url: rec?.url ?? "/api/echo", preview: rec?.preview ?? "", found: rec?.secretsFound ?? [] });
    } catch (e) {
      const rec = networkLog[networkLog.length - 1];
      setRogue({ status: "blocked", message: e instanceof Error ? e.message : String(e), url: rec?.url ?? "/api/echo", preview: rec?.preview ?? "", found: [...(rec?.secretsFound ?? []), ...(rec?.patternsFound ?? [])] });
    }
  }

  async function toggleOffline() {
    const next = !offline;
    ds.setOffline(next);
    setOffline(next);
    if (!next) {
      await ds.flush();
      setPending(ds.pending);
    }
  }

  function toggleFirewall() {
    firewall.setEnabled(!firewallOn);
    setFirewallOn(!firewallOn);
  }

  const stringFields = Object.keys(data).filter((k) => typeof data[k] === "string" || typeof data[k] === "number");
  const lab = (k: string) => scenario.labels?.[k] ?? k;
  const stale = submittedJson !== null && submittedJson !== JSON.stringify(data);
  const formValid = !scenario.form || Object.entries(data).every(([k, v]) => (Array.isArray(v) ? v.length > 0 : false) || /notes/i.test(k) || (typeof v === "number" ? v > 0 : String(v).trim() !== ""));
  const hasInput = Object.values(data).some((v) => (Array.isArray(v) ? v.length > 0 : typeof v === "number" ? v > 0 : String(v).trim() !== ""));
  const journey = [
    { t: "Read on this device", d: !hasInput ? "waiting for your input" : fileFill || upload ? "file read, 0 requests" : "typed here, 0 requests", done: hasInput },
    { t: "Saved in the vault", d: vaultInfo && hasInput ? `${vaultInfo.records} records, ${vaultInfo.requests} requests` : "not saved yet", done: !!vaultInfo && hasInput },
    { t: "Minimised", d: plan && hasInput ? `${Object.keys((plan.payload as object) ?? {}).length} values ready to send` : "nothing to send yet", done: !!plan && hasInput },
    { t: "Server confirmed", d: result && !stale ? `received ${result.receivedFields.length} values` : "press submit", done: !!result && !stale },
  ];
  const recv = scenario.receiver ?? "server";
  const fmt = (v: unknown) => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));
  const usedKeys = new Set<string>();
  const xferRows = plan
    ? plan.classification.map((c) => {
        const all = scenario.derives?.[c.path] ?? [];
        const keys = all.filter((k) => result && k in result.received && !usedKeys.has(k));
        keys.forEach((k) => usedKeys.add(k));
        return { c, keys, derived: all.length > 0 };
      })
    : [];

  /** Problem first, solution second: a normal app uploads everything, then DataShadow runs the same data. */
  async function compareBoth() {
    await sendTraditional();
    await runDataShadow("main");
    document.getElementById("proof")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function submitForm() {
    await runDataShadow("main");
    document.getElementById("lender")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const listFields = Object.keys(data).filter((k) => isRowList(data[k]));

  return (
    <div className="ds-page min-h-screen text-slate-100">
      <header>
        <nav className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-3 px-5 pt-5 md:px-8">
          <Logo />
          <div className="hidden items-center gap-8 md:flex">
            <a href="#try" className="nav-link">Try it</a>
            <a href="#proof" className="nav-link">Proof</a>
            <a href="https://github.com/ayushivats9/datashadow-snh26" target="_blank" rel="noreferrer" className="nav-link">GitHub</a>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {pending > 0 && <Chip tone="bg-amber-500/30 text-amber-200">{pending} queued</Chip>}
            <button onClick={toggleFirewall} className={`pill-btn ${firewallOn ? "" : "alert"}`}>
              {firewallOn ? "Request guard on" : "Request guard off"}
            </button>
            <button onClick={toggleOffline} className={`pill-btn ${offline ? "warn" : ""}`}>
              {offline ? "Offline: reconnect" : "Go offline"}
            </button>
          </div>
        </nav>

        <div className="hero">
          <div>
            <h1 className="hero-h1">
              Send only what is <em>needed</em>.
              <br />
              Keep the rest with you.
            </h1>
            <p className="hero-p">
              <b>{scenario.app}</b> wants to answer: {scenario.question}
            </p>
            <div className="hero-row">
              <a href="#try" className="lime-btn">Try it with your data</a>
              <a href="#proof" className="dark-btn">See the proof</a>
            </div>
            <div className="facts">
              <span><b>{kept}%</b> kept on this device</span>
              <span><b>{networkLog.length}</b> requests inspected</span>
              <span><b>{blockedCount}</b> blocked</span>
              <span><b className={leakedFields ? "bad" : ""}>{leakedFields}</b> sensitive fields left</span>
            </div>
          </div>
          {plan && (
            <Orbit
              fields={plan.classification
                .filter((c) => isRestricted(c.effective))
                .map((c) => ({
                  label: scenario.labels?.[c.path] ?? c.path,
                  sub: c.escalated ? `${c.effective} · escalated` : Array.isArray(data[c.path]) ? `${c.effective} · ${(data[c.path] as unknown[]).length} rows` : `${c.effective} · stays`,
                }))}
              payloadLabel={Object.keys((plan.payload as object) ?? {}).slice(0, 2).join(", ") + (Object.keys((plan.payload as object) ?? {}).length > 2 ? "…" : "")}
              payloadBytes={bytes(plan.payload)}
              serverNote={result ? `✓ received only: ${result.receivedFields.join(", ")}` : `receives only: ${Object.keys((plan.payload as object) ?? {}).join(", ")}`}
            />
          )}
        </div>
      </header>

      <div className="band">
        <h2 className="band-title">Try it with <em>your own</em> data</h2>
        <div className="seg-wrap" onMouseEnter={() => setHoverTabs(true)} onMouseLeave={() => setHoverTabs(false)}>
          <div className="seg" style={{ ["--n" as string]: SCENARIOS.length, ["--i" as string]: Math.max(0, SCENARIOS.findIndex((x) => x.id === scenario.id)) }}>
            <span className="seg-thumb" aria-hidden />
            {SCENARIOS.map((x) => (
              <button key={x.id} onClick={() => switchScenario(x.id)} className={`seg-btn ${x.id === scenario.id ? "on" : ""}`}>
                {x.label}
              </button>
            ))}
          </div>
          <div className="seg-track" aria-hidden>
            <i key={scenario.id} className={auto && !hoverTabs ? "run" : ""} />
          </div>
          <p className="seg-note">{auto && !hoverTabs ? "Switching automatically. Click anywhere to take over." : ""}</p>
        </div>

      <main id="try" className="mx-auto grid max-w-[1400px] grid-cols-1 gap-6 p-4 md:p-8 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-6">
          <div className="tl" style={{ ["--fill" as string]: `${Math.max(0, journey.map((j) => j.done).lastIndexOf(true)) / 3 * 75}%` }}>
            {journey.map((j, i) => (
              <div key={j.t} className={`tl-node ${j.done ? "done" : ""} ${!j.done && (i === 0 || journey[i - 1].done) ? "next" : ""}`}>
                <span className="tl-dot">
                  {j.done ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </span>
                <b>{j.t}</b>
                <small>{j.d}</small>
              </div>
            ))}
          </div>

          <Card title={`1 · ${scenario.formTitle ?? "Your data"}`} subtitle={scenario.formSub ?? "Stored only in this browser. Edit it, add rows, or bring your own."}>
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200"><Icon name="db" size={15} />Saved on this device</span>
              {vaultInfo ? (
                <span className="text-emerald-300">
                  {vaultInfo.records} records · {(vaultInfo.bytes / 1024).toFixed(1)} KB · {vaultInfo.requests} network requests
                </span>
              ) : (
                <span className="text-slate-400">Sample data</span>
              )}
              {vaultInfo?.restored && <Chip tone="bg-sky-500/20 text-sky-300">restored</Chip>}
              <span className="ml-auto flex gap-3">
                <button onClick={loadSample} className="text-slate-400 hover:text-slate-200">
                  Try sample data
                </button>
                <button onClick={deleteAllLocal} className="text-red-400 hover:text-red-300">
                  Delete my local data
                </button>
              </span>
            </div>
            {!scenario.acceptsStatement && (
              <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
                <label className="pill-file">
                  Fill from a file (JSON, TXT or CSV)
                  <input
                    type="file"
                    accept=".json,.txt,.csv,text/plain,application/json,text/csv"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) await fillFromFile(await f.text(), f.name);
                      e.target.value = "";
                    }}
                  />
                </label>
                {fileFill && (
                  <span className="text-emerald-300">
                    Read <b>{fileFill.name}</b> in your browser: {fileFill.count} fields filled in {fileFill.ms} ms, {fileFill.requests} network requests.
                  </span>
                )}
              </div>
            )}
            {scenario.acceptsStatement && (
              <div className="mb-4 rounded-xl border border-dashed border-sky-700/60 bg-sky-950/20 p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="cursor-pointer rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500">
                    Upload bank statement (CSV)
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) await loadStatement(await f.text(), f.name);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <button onClick={downloadSample} className="text-sm text-sky-300 underline-offset-2 hover:underline">
                    Download a sample statement
                  </button>
                </div>
                {upload && (
                  <p className="mt-2 text-sm text-emerald-300">
                    ✓ Parsed <b>{upload.name}</b> in your browser: {upload.count} transactions categorised in {upload.ms} ms. Network requests made while reading it:{" "}
                    <b>{upload.requests}</b>.
                  </p>
                )}
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              {stringFields.map((k) => {
                const cls = plan?.classification.find((c) => c.path === k);
                const isNum = typeof data[k] === "number";
                const long = !isNum && (String(data[k]).length > 40 || /notes|address/i.test(k));
                return (
                  <label key={k} className={long ? "md:col-span-2" : ""}>
                    <span className="mb-1 flex items-center gap-2 text-xs text-slate-400">
                      {lab(k)}
                      {cls && <Chip tone={isRestricted(cls.effective) ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300"}>{cls.effective}</Chip>}
                      {cls?.escalated && <Chip tone="bg-amber-500/20 text-amber-300">escalated: {cls.detected.map((d) => d.detector).join(", ")}</Chip>}
                    </span>
                    {long ? (
                      <textarea value={String(data[k])} onChange={(e) => setField(k, e.target.value)} rows={2} className="w-full rounded-lg bg-slate-950 px-3 py-2 text-sm outline-none ring-1 ring-slate-800 focus:ring-sky-600" />
                    ) : (
                      <input
                        value={String(data[k])}
                        type={isNum ? "number" : k === "dob" ? "date" : "text"}
                        onChange={(e) => setField(k, isNum ? Number(e.target.value) : e.target.value)}
                        className="w-full rounded-lg bg-slate-950 px-3 py-2 text-sm outline-none ring-1 ring-slate-800 focus:ring-sky-600"
                      />
                    )}
                  </label>
                );
              })}
            </div>

            {listFields.map((k) => {
              const cls = plan?.classification.find((c) => c.path === k);
              return (
                <div key={k} className="mt-4">
                  <div className="mb-1 flex items-center gap-2 text-xs text-slate-400">
                    {lab(k)} ({(data[k] as Row[]).length})
                    {cls && <Chip tone="bg-red-500/15 text-red-300">{cls.effective}</Chip>}
                    {cls?.escalated && <Chip tone="bg-amber-500/20 text-amber-300">escalated: found {cls.detected.map((d) => d.detector).join(", ")} inside</Chip>}
                  </div>
                  <RowEditor
                    rows={data[k] as Row[]}
                    template={rowTemplates(scenario.sample)[k]}
                    onChange={(rows) => setField(k, rows)}
                    derive={scenario.acceptsStatement && k === "transactions" ? (r) => ({ ...r, category: categorise(String(r.description ?? "")) }) : undefined}
                  />
                </div>
              );
            })}
            {scenario.form && (
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button onClick={submitForm} disabled={!plan || !formValid} className="submit-btn">
                  {scenario.submitLabel ?? "Submit"}
                  <Icon name="arrow" size={18} />
                </button>
                <button onClick={compareBoth} disabled={!plan || !formValid} className="ghost-btn">
                  Compare with a normal app
                </button>
                {!formValid && <span className="text-xs text-red-400">Fill in every field to submit.</span>}
                {error && <p className="w-full rounded-lg bg-red-950/60 p-3 text-sm text-red-300">{error}</p>}
              </div>
            )}
          </Card>

          {scenario.form && plan && (
            <>
              <div id="lender" />
              <Card badge="NEXT SYSTEM" title={`Your device vs the ${recv}`} subtitle={`Same data, two views. The left column never leaves this browser. The right column is everything the ${recv} received.`}>
                {stale && <p className="mb-3 rounded-lg bg-amber-950/60 p-3 text-sm text-amber-200">You changed the form after submitting. Press “{scenario.submitLabel ?? "Submit"}” again to update the {recv}'s side.</p>}
                <div className="xfer">
                  <div className="xfer-h xfer-h-l">On your device (stays here)</div>
                  <div className="xfer-h xfer-h-r">{recv} (received)</div>
                  {xferRows.map(({ c, keys, derived }) => (
                    <Fragment key={c.path}>
                      <div className="xfer-l">
                        <Icon name="lock" size={14} />
                        <span className="xfer-name">{lab(c.path)}</span>
                        <span className="xfer-val">{Array.isArray(data[c.path]) ? `${(data[c.path] as unknown[]).length} rows` : String(data[c.path])}</span>
                      </div>
                      <div className={`xfer-r ${stale ? "stale" : ""}`}>
                        {!result ? (
                          <span className="xfer-wait">waiting for you to press “{scenario.submitLabel ?? "Submit"}”</span>
                        ) : keys.length ? (
                          keys.map((k) => (
                            <span key={k} className="xfer-chip">
                              {k} <b>{fmt(result.received[k])}</b>
                            </span>
                          ))
                        ) : derived ? (
                          <span className="xfer-note">combined into the values above</span>
                        ) : (
                          <span className="xfer-no">
                            {c.effective === "PUBLIC" ? `Not sent. Public data, but the ${recv} doesn't need it.` : `Not sent. The ${recv} doesn't need it.`}
                          </span>
                        )}
                      </div>
                    </Fragment>
                  ))}
                </div>
                <div className="xfer-foot">
                  <span>
                    The {recv} received <b>{result ? result.receivedFields.length : 0}</b> value{result && result.receivedFields.length === 1 ? "" : "s"}
                    {result ? ` (${bytes(result.received)} B)` : ""} from your <b>{plan.classification.length}</b> fields ({plan.bytesOriginal} B).
                  </span>
                  <span>{vaultInfo ? `Stored in this browser (IndexedDB): ${vaultInfo.records} records, network requests to save: ${vaultInfo.requests}` : "Stored in this browser only."}</span>
                </div>
                {result && <p className="mt-3 font-medium">{result.headline}</p>}
                {result && (
                  <div className="metric-strip" aria-label="Measured data reduction">
                    <div>
                      <b>{plan.classification.length}</b>
                      <span>fields entered</span>
                    </div>
                    <div>
                      <b>{result.receivedFields.length}</b>
                      <span>values transmitted</span>
                    </div>
                    <div>
                      <b>{plan.bytesOriginal ? Math.max(0, Math.round((1 - bytes(result.received) / plan.bytesOriginal) * 100)) : 0}%</b>
                      <span>smaller payload (JSON bytes)</span>
                    </div>
                    <div>
                      <b>
                        {plan.bytesOriginal} → {bytes(result.received)} B
                      </b>
                      <span>entered vs received, not total traffic</span>
                    </div>
                  </div>
                )}
              </Card>

              <Card title="Add it to your app">
                <div className="steps3">
                  <div>
                    <span>1</span> Install the page-wide guard once
                  </div>
                  <div>
                    <span>2</span> Declare what the {recv} may receive
                  </div>
                  <div>
                    <span>3</span> Call execute instead of fetch
                  </div>
                </div>
                <pre className="mt-3 overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-sky-200">
                  {`import { createDataShadow, createFirewall, secretsFrom } from "datashadow";

// 1. Page-wide guard: blocks any fetch / XHR / beacon carrying the user's values
let secrets = [];
createFirewall({ secrets: () => secrets, onRecord: log }).install();

// 2. Declare what the ${recv} may receive and how to shrink the data in the browser
const ds = createDataShadow();
ds.registerTask({
  name: "${scenario.task}",
  inputs:  ${JSON.stringify(scenario.config.inputs)},
  payload: ${JSON.stringify(scenario.config.payload)},
  mode: "${scenario.config.mode}",
  minimize: (form) => ({ /* only what the ${recv} needs */ }),
  remote:   (payload) => fetch(url, { method: "POST", body: JSON.stringify(payload) }).then((r) => r.json()),
});

// 3. Call execute() instead of fetch()
secrets = secretsFrom(form, ds.preview("${scenario.task}", form).classification);
await ds.execute("${scenario.task}", form);

// Full runnable file: docs/integration-example.mts`}
                </pre>
              </Card>
            </>
          )}

          {plan && (
            <Card title="2 · What DataShadow will do" subtitle="Decided in your browser, from your data and the app's policy, before anything is sent.">
              <div className="grid gap-4 md:grid-cols-3">
                <Glass
                  tone="rose"
                  icon="lock"
                  title="Your device"
                  label="Original data"
                  big={`${plan.bytesOriginal} B`}
                  meta={`${plan.classification.length} fields`}
                  dots={0}
                  footLeft="Stays here"
                  footRight={`${restrictedCount} locked`}
                />
                <Glass
                  tone="green"
                  icon="shield"
                  title="DataShadow"
                  label="Minimized to"
                  big={`${bytes(plan.payload)} B`}
                  meta={`${kept}% smaller`}
                  dots={Math.max(1, Math.round(((100 - kept) / 100) * 30))}
                  footLeft="Guard check"
                  footRight={plan.guard?.allowed ? "✓ passed" : "✕ blocked"}
                />
                <Glass
                  tone="ink"
                  icon="server"
                  title="Server"
                  label="Will receive"
                  big={`${Object.keys((plan.payload as object) ?? {}).length} fields`}
                  meta={plan.decision.location === "REMOTE" ? "remote task" : "local only"}
                  dots={Math.min(30, Object.keys((plan.payload as object) ?? {}).length * 3)}
                  footLeft={Object.keys((plan.payload as object) ?? {}).join(", ")}
                  footRight=""
                />
              </div>
            </Card>
          )}

          <Card title="3 · Run it and compare" subtitle="Each button makes a real request. Watch the network monitor on the right.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Action tone="green" icon="shield" title="Run with DataShadow" desc="Sends only the minimized payload" onClick={() => runDataShadow("main")} disabled={!plan} />
              <Action tone="rose" icon="send" title="Send like a traditional app" desc="Posts your whole profile, as most apps do" onClick={sendTraditional} />
              <Action tone="ink" icon="eyeoff" title="Run a rogue analytics script" desc="Skips the SDK and calls fetch() with your details" onClick={runRogueScript} />
              <Action tone="sand" icon="bug" title="Run a buggy task" desc={scenario.leakNote} onClick={() => runDataShadow("leak")} />
            </div>

            {report && report.status !== "done" && (
              <p className={`mt-4 rounded-lg p-3 text-sm ${report.status === "blocked" ? "bg-red-950/60 text-red-300" : "bg-amber-950/60 text-amber-200"}`}>
                {report.status === "blocked" && <>✕ SDK guard blocked the task. {report.guard?.violations.join(" ")} Nothing was sent.</>}
                {report.status === "queued" && <>● Offline: the minimized payload is queued and sends when you reconnect. Raw data is never queued.</>}
              </p>
            )}
            {rogue && (
              <div className={`rogue-card ${rogue.status}`}>
                <div className="rogue-head">
                  <b>{rogue.status === "blocked" ? "BLOCKED" : "LEAKED"}</b>
                  <span>Rogue script: POST {rogue.url}</span>
                </div>
                <div className="rogue-row">
                  <small>It tried to send</small>
                  <code>{rogue.preview || "(preview unavailable)"}</code>
                </div>
                <div className="rogue-row">
                  <small>{rogue.status === "blocked" ? "Why it was stopped" : "What happened"}</small>
                  <span>
                    {rogue.status === "blocked"
                      ? `The request body contained the user's own values (${[...new Set(rogue.found)].join(", ")}). The guard threw before anything left the page.`
                      : rogue.message}
                  </span>
                </div>
              </div>
            )}
            {error && <p className="mt-4 rounded-lg bg-red-950/60 p-3 text-sm text-red-300">{error}</p>}

            {result && (
              <div className="mt-5">
                <p className="mb-2 font-medium">{result.headline}</p>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-slate-400">
                      <th className="pb-1">Item</th>
                      <th className="pb-1">You</th>
                      <th className="pb-1">{result.referenceLabel}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((r) => (
                      <tr key={r.label} className="border-t border-slate-800">
                        <td className="py-1.5">{r.label}</td>
                        <td>{r.you}</td>
                        <td className={r.verdict === "warn" ? "text-amber-300" : r.verdict === "good" ? "text-emerald-300" : "text-slate-300"}>{r.reference}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div id="proof" />
          <Card title="4 · The receipt: field by field" subtitle="Reported back by the server itself. Everything you typed is on the left; the right shows what the server actually got.">
            {!result || !plan ? (
              <p className="rounded-xl bg-slate-950 p-4 text-sm text-slate-400">Submit to see the receipt.</p>
            ) : (
              <>
                <div className="overflow-hidden rounded-xl border border-slate-800">
                  {plan.classification.map((c) => {
                    const v = data[c.path];
                    const shown = Array.isArray(v) ? `${v.length} rows` : String(v);
                    const keys = (scenario.derives?.[c.path] ?? []).filter((k) => k in result.received);
                    return (
                      <div key={c.path} className="grid grid-cols-[1fr_1fr] items-center gap-3 border-b border-slate-800 bg-slate-900 px-4 py-2.5 text-sm last:border-b-0 md:grid-cols-[220px_1fr_1fr]">
                        <div className="font-medium">{lab(c.path)}</div>
                        <div className="truncate text-slate-400">{shown}</div>
                        <div className="col-span-2 md:col-span-1">
                          {keys.length ? (
                            <span className="text-emerald-300">
                              → became{" "}
                              {keys.map((k) => (
                                <code key={k} className="mr-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-xs">
                                  {k} = {JSON.stringify(result.received[k]).slice(0, 40)}
                                </code>
                              ))}
                            </span>
                          ) : (
                            <span className="text-red-300">✕ never left this device</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-3 text-sm">
                  The server received <b>{result.receivedFields.length}</b> field{result.receivedFields.length === 1 ? "" : "s"} ({bytes(result.received)} B) out of the <b>{plan.classification.length}</b> you entered ({plan.bytesOriginal} B).
                </p>
              </>
            )}

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-red-300">Traditional app, server received</span>
                  {traditional && <span className="text-slate-400">{traditional.bytes} bytes</span>}
                </div>
                {traditional ? <Json value={traditional.received} tone="text-red-300" /> : <p className="rounded-lg bg-slate-950 p-3 text-xs text-slate-500">Click “Send like a traditional app”.</p>}
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-300">DataShadow, server received</span>
                  {result && <span className="text-slate-400">{bytes(result.received)} bytes</span>}
                </div>
                {result ? <Json value={result.received} tone="text-emerald-300" /> : <p className="rounded-lg bg-slate-950 p-3 text-xs text-slate-500">Click “Run with DataShadow”.</p>}
              </div>
            </div>
          </Card>

          {plan && (
            <details className="sec">
              <summary className="cursor-pointer text-base font-semibold">5 · Under the hood: classification and SDK configuration</summary>
              <table className="mt-4 w-full text-sm">
                <thead>
                  <tr className="text-left text-slate-400">
                    <th className="pb-2">Field</th>
                    <th className="pb-2">Declared by developer</th>
                    <th className="pb-2">Effective</th>
                    <th className="pb-2">Detected in values</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.classification.map((c) => (
                    <tr key={c.path} className="border-t border-slate-800">
                      <td className="py-1.5 font-mono text-xs">{c.path}</td>
                      <td className="text-slate-400">{c.declared ?? "-"}</td>
                      <td className={isRestricted(c.effective) ? "text-red-400" : "text-emerald-300"}>
                        {c.effective}
                        {c.escalated && <span className="ml-2 text-xs text-amber-300">escalated</span>}
                      </td>
                      <td className="text-xs text-slate-400">{c.detected.map((d) => `${d.detector} ${Math.round(d.confidence * 100)}%`).join(", ") || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mb-1 mt-5 text-xs text-slate-400">The only code a developer writes for this app:</p>
              <pre className="overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-sky-200">
                {`ds.registerTask({
  name: "${scenario.task}",
  inputs:  ${JSON.stringify(scenario.config.inputs)},
  payload: ${JSON.stringify(scenario.config.payload)},
  mode: "${scenario.config.mode}",
  minimize, // runs in the browser
  remote,   // receives ONLY the minimized payload
});`}
              </pre>
            </details>
          )}
        </div>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <section className="sec">
            <div className="mb-3 flex items-center gap-2">
              <button onClick={() => setTab("network")} className={`tab ${tab === "network" ? "on" : ""}`}>
                Network monitor
              </button>
              <button onClick={() => setTab("decisions")} className={`tab ${tab === "decisions" ? "on" : ""}`}>
                SDK decisions
              </button>
              <button
                onClick={() => {
                  clearNetworkLog();
                  ds.events.length = 0;
                  setEvents([]);
                }}
                className="ml-auto text-xs text-slate-500 hover:text-slate-300"
              >
                Clear
              </button>
            </div>

            {tab === "network" ? (
              <>
                <ol className="max-h-[70vh] space-y-2 overflow-auto">
                  {records.length === 0 && <li className="text-sm text-slate-500">No requests yet.</li>}
                  {records.map((r) => (
                    <li key={r.id} className={`rounded-lg border p-2.5 text-xs ${r.status === "blocked" ? "border-red-900/60 bg-red-950/30" : r.secretsFound.length ? "border-red-700 bg-red-950/50" : "border-slate-800 bg-slate-950"}`}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Chip tone={r.status === "blocked" ? "bg-red-600 text-white" : r.secretsFound.length ? "bg-red-500/30 text-red-200" : "bg-emerald-600/30 text-emerald-200"}>
                          {r.status === "blocked" ? "BLOCKED" : r.secretsFound.length ? "LEAKED" : "ALLOWED"}
                        </Chip>
                        <Chip tone="bg-slate-800 text-slate-300">{r.via === "sdk" ? "via SDK" : "direct fetch"}</Chip>
                        <span className="font-mono text-slate-300">
                          {r.method} {r.url}
                        </span>
                        <span className="ml-auto text-slate-500">{r.bytes} B</span>
                      </div>
                      {(r.secretsFound.length > 0 || r.patternsFound.length > 0) && (
                        <div className="mt-1 text-red-300">
                          Contains your: {r.secretsFound.length ? r.secretsFound.join(", ") : `${r.patternsFound.join(", ")} pattern`}
                        </div>
                      )}
                      <div className="mt-1 break-all font-mono text-[11px] text-slate-500">{r.preview || "(empty body)"}</div>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <ol className="max-h-[70vh] space-y-2 overflow-auto font-mono text-xs">
                {events.length === 0 && <li className="text-slate-500">No events yet.</li>}
                {[...events].reverse().map((e) => (
                  <li key={e.id} className="rounded-lg bg-slate-950 p-2">
                    <span className={`font-bold ${EVENT_STYLE[e.kind]}`}>{e.kind.toUpperCase()}</span> <span className="text-slate-500">{e.task}</span>
                    <div className="text-slate-300">{e.detail}</div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </main>
      </div>
      <footer className="foot">
        <div className="foot-in">
          <span>datashadow</span>
          <span>SNH'26, Web Development, SNH-WD-03</span>
          <a href="https://github.com/ayushivats9/datashadow-snh26" target="_blank" rel="noreferrer">GitHub</a>
        </div>
      </footer>
    </div>
  );
}
