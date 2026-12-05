import {
  HAZARD_COLORS,
  HAZARD_LABELS,
  HAZARD_ORDER,
  KIND_COLORS,
  KIND_LABELS,
  KIND_ORDER,
  fmt,
} from './theme'

export default function Controls({
  activeHazards,
  onToggleHazard,
  visibleKinds,
  onToggleKind,
  zones,
  today,
}) {
  return (
    <aside className="panel controls">
      <header className="brand">
        <div className="brand-title">MomenTUM</div>
        <div className="brand-sub">Valparaíso · 3D twin</div>
        {today?.synthetic && <span className="badge badge-synth">synthetic data</span>}
      </header>

      <section>
        <h3>Worst-case hazards</h3>
        <div className="chips">
          {HAZARD_ORDER.map((h) => (
            <button
              key={h}
              className={`chip ${activeHazards.has(h) ? 'on' : ''}`}
              onClick={() => onToggleHazard(h)}
            >
              <span className="dot" style={{ background: HAZARD_COLORS[h] }} />
              {HAZARD_LABELS[h]}
              {!zones[h] && <span className="chip-note">blocks</span>}
            </button>
          ))}
        </div>
        {activeHazards.has('quake_pga') && (
          <p className="note">
            Shaking covers the whole commune. Quake is a structural overlay
            (seismic code, base isolation), never a reduction in exposure.
          </p>
        )}
      </section>

      <section>
        <h3>Layers</h3>
        <div className="chips">
          {KIND_ORDER.map((k) => (
            <button
              key={k}
              className={`chip ${visibleKinds.has(k) ? 'on' : ''}`}
              onClick={() => onToggleKind(k)}
            >
              <span className="dot" style={{ background: KIND_COLORS[k] }} />
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3>Today → plan · residents in zone</h3>
        <table className="score">
          <tbody>
            {HAZARD_ORDER.map((h) => {
              const row = today?.hazards?.[h]
              if (!row) return null
              return (
                <tr key={h}>
                  <td>
                    <span className="dot" style={{ background: HAZARD_COLORS[h] }} />
                    {HAZARD_LABELS[h]}
                  </td>
                  <td className="num">{fmt(row.today.residents_in_zone)}</td>
                  <td className="arrow">→</td>
                  <td className="num plan">{fmt(row.plan.residents_in_zone)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="note">
          Every number carries a receipt in the data side&apos;s ledger. Click a
          block to see its receipts.
        </p>
      </section>

      <footer className="panel-foot">
        Vertical exaggeration ×8 · lon/lat EPSG:4326
      </footer>
    </aside>
  )
}
