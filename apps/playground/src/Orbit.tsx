// The hero visual: your sensitive fields orbit inside the device, behind the
// DataShadow request guard ring. Only the minimized payload travels out to the
// server; a rogue tracker bounces off the ring. Driven by the real plan data.

export interface OrbitField {
  label: string;
  sub: string;
}

const CARD_STYLES = [
  { bg: "#efe9da", fg: "#1b2433" },
  { bg: "#e5483b", fg: "#fff8f0" },
  { bg: "#d6f04a", fg: "#1b2433" },
  { bg: "#ffffff", fg: "#1b2433" },
  { bg: "#d98b5f", fg: "#fff8f0" },
  { bg: "#1b2433", fg: "#d6f04a" },
];
const TILTS = [-8, 6, -4, 9, -10, 5];

export function Orbit({
  fields,
  payloadLabel,
  payloadBytes,
  serverNote,
}: {
  fields: OrbitField[];
  payloadLabel: string;
  payloadBytes: number;
  serverNote: string;
}) {
  const shown = fields.slice(0, 6);
  return (
    <div className="orbit-stage" aria-label="Diagram: sensitive fields stay on your device; only the minimized payload reaches the server.">
      <div className="orbit-tracker-track" aria-hidden>
        <div className="orbit-tracker">
          <span>tracker</span>
          <small>email, phone…</small>
        </div>
      </div>

      <div className="orbit-travel-track" aria-hidden>
        <div className="orbit-travel">
          <span>{payloadLabel}</span>
          <small>{payloadBytes} B · allowed</small>
        </div>
      </div>

      <div className="orbit-server">
        <div className="orbit-server-title">Server</div>
        <div className="orbit-server-note">{serverNote}</div>
      </div>

      <div className="orbit-center">
        <div className="orbit-ring" aria-hidden />
        <span className="orbit-ring-label">DataShadow request guard</span>
        <div className="orbit-spin">
          {shown.map((f, i) => {
            const angle = (360 / shown.length) * i;
            const style = CARD_STYLES[i % CARD_STYLES.length];
            return (
              <div key={f.label} className="orbit-slot" style={{ transform: `rotate(${angle}deg) translateX(var(--orbit-r)) rotate(${-angle}deg)` }}>
                <div className="orbit-counter">
                  <div className="orbit-card" style={{ background: style.bg, color: style.fg, ["--tilt" as string]: `${TILTS[i % TILTS.length]}deg`, animationDelay: `${-i * 0.7}s` }}>
                    <span>{f.label}</span>
                    <small>{f.sub}</small>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="orbit-core">
          <div className="orbit-core-title">Your device</div>
          <div className="orbit-core-sub">{fields.length} fields stay</div>
        </div>
      </div>
    </div>
  );
}
