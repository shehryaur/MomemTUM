import {
  HAZARD_COLORS,
  HAZARD_LABELS,
  HAZARD_ORDER,
  KIND_COLORS,
  KIND_LABELS,
  fmt,
} from './theme'

export default function Details({ feature, onClose }) {
  if (!feature) return null
  const p = feature.properties

  return (
    <aside className="panel details">
      <button className="close" onClick={onClose} aria-label="Close">
        ×
      </button>
      <div className="details-kind" style={{ color: KIND_COLORS[p.kind] }}>
        {KIND_LABELS[p.kind] ?? p.kind}
      </div>
      <h2>{p.name}</h2>

      <div className="metrics">
        <div>
          <span className="metric">{fmt(p.residents)}</span>
          <span className="metric-label">residents</span>
        </div>
        <div>
          <span className="metric">{fmt(p.built_m2)}</span>
          <span className="metric-label">built m²</span>
        </div>
        <div>
          <span className="metric">{p.height_m} m</span>
          <span className="metric-label">height</span>
        </div>
      </div>

      <h3>Hazards at this block</h3>
      <div className="hazard-grid">
        {HAZARD_ORDER.map((h) => (
          <div key={h} className={`hazard ${p.hazards[h] ? 'hit' : ''}`}>
            <span className="dot" style={{ background: HAZARD_COLORS[h] }} />
            {HAZARD_LABELS[h]}
            <span className="hazard-state">
              {p.hazards[h] ? 'in zone' : 'clear'}
            </span>
          </div>
        ))}
      </div>

      {Object.keys(p.numbers || {}).length > 0 && (
        <>
          <h3>Numbers</h3>
          <ul className="numbers">
            {Object.entries(p.numbers).map(([k, v]) => (
              <li key={k}>
                <span>{k}</span>
                <b>{v}</b>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>Receipts</h3>
      <ul className="receipts">
        {p.receipts.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>

      {p.synthetic && (
        <p className="note">
          Synthetic demo feature: no PangeAI receipt behind these numbers.
        </p>
      )}
    </aside>
  )
}
