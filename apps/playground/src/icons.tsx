// Hand-drawn line icons and the DataShadow logo. No emoji, no icon library, no network.

const PATHS = {
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  server: (
    <>
      <rect x="4" y="4" width="16" height="6" rx="1.8" />
      <rect x="4" y="14" width="16" height="6" rx="1.8" />
      <path d="M8 7h.01M8 17h.01" />
    </>
  ),
  send: <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />,
  eyeoff: (
    <>
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <path d="M1 1l22 22" />
    </>
  ),
  bug: (
    <>
      <ellipse cx="12" cy="14" rx="5" ry="6" />
      <path d="M12 8V4M9 4l1.5 2.5M15 4l-1.5 2.5M7 12H3M17 12h4M7.5 17L4 19M16.5 17l3.5 2" />
    </>
  ),
  arrow: <path d="M7 17L17 7M8 7h9v9" />,
  db: (
    <>
      <ellipse cx="12" cy="5" rx="8" ry="3" />
      <path d="M20 5v14c0 1.7-3.6 3-8 3s-8-1.3-8-3V5M20 12c0 1.7-3.6 3-8 3s-8-1.3-8-3" />
    </>
  ),
  doc: <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8" />,
  wallet: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <path d="M3 10h18M16 14.5h.01" />
    </>
  ),
  heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" />,
  bag: <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0" />,
  laptop: (
    <>
      <rect x="3.5" y="5" width="17" height="11" rx="2" />
      <path d="M2 20h20" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}>
      {PATHS[name]}
    </svg>
  );
}

/** Mark: a "D" casting a lime shadow (your data, and the part that never leaves). Wordmark: plain lowercase, "data" bold, "shadow" light. */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <span className="logo" aria-label="datashadow">
      <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
        <path d="M12 9h8.5a11 11 0 0 1 0 22H12z" fill="#d6f04a" transform="translate(4.5 4)" />
        <path d="M12 9h8.5a11 11 0 0 1 0 22H12z" fill="#111a2a" />
      </svg>
      <span className="logo-word">
        <b>data</b>
        <span>shadow</span>
      </span>
    </span>
  );
}
