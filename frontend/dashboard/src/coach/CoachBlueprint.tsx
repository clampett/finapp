// Illustrated the comparison process without displaying decorative paths as calculated investment performance.
export function CoachBlueprint() {
  return (
    <div
      className="ac-blueprint"
      aria-label="Experiment diagram: one scenario, a baseline, and one changed assumption"
    >
      <svg
        viewBox="0 0 400 230"
        role="img"
        aria-label="One starting scenario branches into baseline and what-if assumptions"
      >
        <circle cx="62" cy="115" r="34" className="ac-blueprint-source" />
        <circle cx="62" cy="115" r="47" className="ac-blueprint-orbit" />
        <path
          d="M97 115 C176 115 165 54 253 54 M97 115 C176 115 165 177 253 177"
          className="ac-blueprint-route"
        />
        <path
          d="M97 115 C176 115 165 54 253 54 M97 115 C176 115 165 177 253 177"
          className="ac-blueprint-current"
        />
        <text x="62" y="122" textAnchor="middle" className="ac-blueprint-spark">
          ✧
        </text>
        <rect x="253" y="22" width="132" height="65" rx="15" className="ac-blueprint-card" />
        <rect x="253" y="145" width="132" height="65" rx="15" className="ac-blueprint-card" />
        <circle cx="271" cy="45" r="3" fill="var(--ui-paint-60a5fa)" />
        <circle cx="271" cy="169" r="3" fill="var(--color-coral)" />
        <text x="282" y="49" className="ac-blueprint-label">
          Baseline
        </text>
        <text x="269" y="70" className="ac-svg-hint">
          Your starting plan
        </text>
        <text x="282" y="173" className="ac-blueprint-label">
          What-if
        </text>
        <text x="269" y="194" className="ac-svg-hint">
          One input changed
        </text>
      </svg>
      <span>Baseline and adjusted scenario</span>
    </div>
  );
}
