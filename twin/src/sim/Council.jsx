import {
  HAZARDS, HAZARD_SHORT, MAYORS, WORLD_COLOR, WORLD_ICON, WORLD_LABEL, WORLD_ORDER,
  compact, floodTotal, fmt, peopleCut, sourceFile, srcPath, stepOf, winnerAt, yearAt,
} from './simData'

const chart = { w: 332, h: 186, l: 42, r: 8, t: 10, b: 26 }

function Panel({ title, source, children, open = false }) {
  return (
    <details className="sim-council-panel" open={open}>
      <summary title={`source: ${source}`}>{title}</summary>
      {children}
    </details>
  )
}

function Legend({ items }) {
  return (
    <div className="sim-chart-legend">
      {items.map(([label, color]) => (
        <span key={label}><i style={{ background: color }} />{label}</span>
      ))}
    </div>
  )
}

function Frontier({ sim, step }) {
  const points = []
  for (const w of WORLD_ORDER) {
    for (const s of sim.worlds[w] ?? []) {
      points.push({ w, step: s.step, moved: s.scoreboard?.people_moved ?? 0, cut: peopleCut(sim, s.scoreboard?.after) })
    }
  }
  if (!points.length) return null
  const xs = points.map((p) => p.moved)
  const ys = points.map((p) => p.cut)
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)]
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)]
  const sx = (v) => chart.l + ((v - x0) / (x1 - x0 || 1)) * (chart.w - chart.l - chart.r)
  const sy = (v) => chart.h - chart.b - ((v - y0) / (y1 - y0 || 1)) * (chart.h - chart.t - chart.b)
  const ticks = [0, 0.5, 1]
  return (
    <>
      <svg className="sim-chart" viewBox={`0 0 ${chart.w} ${chart.h}`} role="img" aria-label="frontier: people moved against people out of hazard zones">
        {ticks.map((f) => (
          <g key={f}>
            <line x1={chart.l} x2={chart.w - chart.r} y1={sy(y0 + f * (y1 - y0))} y2={sy(y0 + f * (y1 - y0))} className="sim-grid" />
            <text x={chart.l - 4} y={sy(y0 + f * (y1 - y0)) + 3} textAnchor="end" className="sim-axis">{compact(y0 + f * (y1 - y0))}</text>
            <text x={sx(x0 + f * (x1 - x0))} y={chart.h - 8} textAnchor="middle" className="sim-axis">{compact(x0 + f * (x1 - x0))}</text>
          </g>
        ))}
        {WORLD_ORDER.map((w) => {
          const pts = points.filter((p) => p.w === w).sort((a, b) => a.step - b.step)
          if (!pts.length) return null
          return (
            <g key={w}>
              <polyline points={pts.map((p) => `${sx(p.moved)},${sy(p.cut)}`).join(' ')} fill="none" stroke={WORLD_COLOR[w]} strokeWidth="1" opacity="0.5" />
              {pts.map((p) => (
                <circle key={p.step} cx={sx(p.moved)} cy={sy(p.cut)} r={p.step === step ? 5 : 3}
                  fill={WORLD_COLOR[w]} opacity={p.step === step ? 1 : 0.55}
                  stroke={p.step === step ? '#f8fafc' : 'none'} strokeWidth="1">
                  <title>{`${WORLD_LABEL[w]} step ${p.step}: ${fmt(p.moved)} people moved, ${fmt(p.cut)} people out of worst-case zones`}</title>
                </circle>
              ))}
            </g>
          )
        })}
      </svg>
      <p className="sim-caption">x: people moved (cumulative) · y: people out of the four worst-case zones (today − step).
        One dot per sandbox-step; the ringed dots are step {step}.</p>
      <Legend items={WORLD_ORDER.map((w) => [WORLD_LABEL[w], WORLD_COLOR[w]])} />
    </>
  )
}

function Compare({ sim, step }) {
  const rows = WORLD_ORDER.map((w) => ({ w, s: stepOf(sim, w, step) }))
  const after = (s) => s?.scoreboard?.after ?? sim.today?.after ?? {}
  const best = Object.fromEntries(HAZARDS.map((h) => [h, Math.min(...rows.map(({ s }) => after(s)[h] ?? Infinity))]))
  return (
    <div className="sim-scroll">
      <table className="sim-table">
        <thead>
          <tr>
            <th>World</th><th>Moved</th>
            {HAZARDS.map((h) => <th key={h}>{HAZARD_SHORT[h]}</th>)}
            <th>Homes</th><th>Vacated</th><th>Biomass t</th><th>Green ha</th><th>MW</th><th>Locks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ w, s }) => {
            const b = after(s)
            const sc = s?.scoreboard ?? {}
            return (
              <tr key={w}>
                <td className="sim-world-name"><i style={{ background: WORLD_COLOR[w] }} />{WORLD_LABEL[w]}</td>
                <td title={`source: ${srcPath(sim, w, step, 'scoreboard.people_moved')}`}>{fmt(sc.people_moved ?? 0)}</td>
                {HAZARDS.map((h) => (
                  <td key={h} className={b[h] === best[h] ? 'best' : ''}
                    title={`source: ${srcPath(sim, w, step, `scoreboard.after.${h}`)}`}>{fmt(b[h])}</td>
                ))}
                <td title={`source: ${srcPath(sim, w, step, 'built')}`}>{fmt(s?.built?.length ?? 0)}</td>
                <td title={`source: ${srcPath(sim, w, step, 'vacated')}`}>{fmt(s?.vacated?.length ?? 0)}</td>
                <td title={`source: ${srcPath(sim, w, step, 'scoreboard.biomass_t')}`}>{compact(sc.biomass_t)}</td>
                <td title={`source: ${srcPath(sim, w, step, 'scoreboard.green_ha')}`}>{compact(sc.green_ha)}</td>
                <td title={`source: ${srcPath(sim, w, step, 'scoreboard.clean_mw')}`}>{fmt(sc.clean_mw)}</td>
                <td title={`source: ${srcPath(sim, w, step, 'scoreboard.locks_ok')}`}>{sc.locks_ok === false ? '✗' : '✓'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="sim-caption">Step {step} ({yearAt(sim, step)}). Hazard counts are people still in each worst-case zone;
        green marks the best sandbox in that column. Homes and vacated tiles are cumulative.</p>
    </div>
  )
}

function Ethics({ sim, step }) {
  const win = winnerAt(sim, step)
  // gate is a per-world map in some runs and a single boolean in others
  const gate = (m) => {
    if (!win) return '–'
    const g = win.gate
    if (g && typeof g === 'object') return g[m] ? '✓' : '✗'
    if (typeof g === 'boolean') return m === win.mayor ? (g ? '✓' : '✗') : '–'
    return '–'
  }
  const rows = MAYORS.map((m) => ({ m, s: stepOf(sim, m, step) }))
  const best = Object.fromEntries(HAZARDS.map((h) => [
    h, Math.min(...rows.map(({ s }) => s?.scoreboard?.after?.[h] ?? Infinity)),
  ]))
  return (
    <>
      <table className="sim-table sim-ethics">
        <thead>
          <tr><th>Sandbox</th>{HAZARDS.map((h) => <th key={h}>{HAZARD_SHORT[h]}</th>)}<th>Cells</th><th>Gate</th><th /></tr>
        </thead>
        <tbody>
          {rows.map(({ m, s }) => (
            <tr key={m} className={win?.mayor === m ? 'win' : ''}>
              <td className="sim-world-name">{WORLD_LABEL[m]}</td>
              {HAZARDS.map((h) => (
                <td key={h} className={s?.scoreboard?.after?.[h] === best[h] ? 'best' : ''}
                  title={`source: ${srcPath(sim, m, step, `scoreboard.after.${h}`)}`}>
                  {fmt(s?.scoreboard?.after?.[h])}
                </td>
              ))}
              <td title={`source: ${sourceFile(sim)} · winner_by_step[step ${step}].cells_won`}>{win ? `${win.cells_won?.[m] ?? 0}/8` : '–'}</td>
              <td title="hazard gate: fewer people and buildings than today in each movable hazard">
                {gate(m)}
              </td>
              <td>{win?.mayor === m ? '★' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sim-rule" title={win?.rule ? `source: ${sourceFile(sim)} · winner_by_step[step ${step}].rule` : undefined}>
        {win?.rule ?? 'No winner recorded at step 0.'}
      </p>
    </>
  )
}

function Learning({ sim }) {
  const series = WORLD_ORDER.map((w) => ({
    w,
    pts: (sim.worlds[w] ?? []).map((s) => ({
      step: s.step,
      y: (s.scoreboard?.after?.landslide ?? 0) + (s.scoreboard?.after?.wildfire ?? 0),
    })),
  }))
  const ys = series.flatMap((s) => s.pts.map((p) => p.y))
  if (!ys.length) return null
  const maxStep = Math.max(...series.flatMap((s) => s.pts.map((p) => p.step)))
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)]
  const sx = (v) => chart.l + (v / (maxStep || 1)) * (chart.w - chart.l - chart.r)
  const sy = (v) => chart.h - chart.b - ((v - y0) / (y1 - y0 || 1)) * (chart.h - chart.t - chart.b)
  const ticks = [0, 0.5, 1]
  return (
    <>
      <svg className="sim-chart" viewBox={`0 0 ${chart.w} ${chart.h}`} role="img" aria-label="learning curve: people in landslide and wildfire zones per step">
        {ticks.map((f) => (
          <g key={f}>
            <line x1={chart.l} x2={chart.w - chart.r} y1={sy(y0 + f * (y1 - y0))} y2={sy(y0 + f * (y1 - y0))} className="sim-grid" />
            <text x={chart.l - 4} y={sy(y0 + f * (y1 - y0)) + 3} textAnchor="end" className="sim-axis">{compact(y0 + f * (y1 - y0))}</text>
          </g>
        ))}
        {Array.from({ length: maxStep + 1 }, (_, k) => (
          <text key={k} x={sx(k)} y={chart.h - 8} textAnchor="middle" className="sim-axis">{k}</text>
        ))}
        {series.map(({ w, pts }) => (
          <g key={w}>
            <polyline points={pts.map((p) => `${sx(p.step)},${sy(p.y)}`).join(' ')} fill="none" stroke={WORLD_COLOR[w]} strokeWidth="1.6" />
            {pts.map((p) => (
              <circle key={p.step} cx={sx(p.step)} cy={sy(p.y)} r="2.6" fill={WORLD_COLOR[w]}>
                <title>{`${WORLD_LABEL[w]} step ${p.step}: ${fmt(p.y)} people in landslide + wildfire zones`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <p className="sim-caption">People still in landslide + wildfire zones after each step (lower is better). x: step.</p>
      <Legend items={WORLD_ORDER.map((w) => [WORLD_LABEL[w], WORLD_COLOR[w]])} />
    </>
  )
}

function Bulletin({ sim, step }) {
  if (!step) return <p className="sim-muted">No step replayed yet.</p>
  return (
    <div className="sim-bulletins">
      {WORLD_ORDER.map((w) => {
        const s = stepOf(sim, w, step)
        if (!s) return null
        return (
          <div key={w} className="sim-bulletin" data-testid={`sim-bulletin-${w}`}>
            <b><span className="sim-icon">{WORLD_ICON[w]}</span> {WORLD_LABEL[w]}</b>
            <p title={`source: ${srcPath(sim, w, step, 'bulletin')}`}>{s.bulletin}</p>
          </div>
        )
      })}
    </div>
  )
}

export function Council({ sim, step }) {
  return (
    <div className="sim-council" data-testid="sim-council">
      <Panel title="Frontier · moved vs out of zones" source={`${sourceFile(sim)} · worlds.*.scoreboard`} open>
        <Frontier sim={sim} step={step} />
      </Panel>
      <Panel title={`Compare the five worlds · step ${step}`} source={`${sourceFile(sim)} · worlds.*[${Math.max(0, step - 1)}]`}>
        <Compare sim={sim} step={step} />
      </Panel>
      <Panel title="Ethics · judges' rubric" source={`${sourceFile(sim)} · winner_by_step[step ${step}]`}>
        <Ethics sim={sim} step={step} />
      </Panel>
      <Panel title="Learning curve · per sandbox" source={`${sourceFile(sim)} · worlds.*.scoreboard.after`}>
        <Learning sim={sim} />
      </Panel>
      <Panel title={`Bulletin · step ${step}`} source={`${sourceFile(sim)} · worlds.*[${Math.max(0, step - 1)}].bulletin`}>
        <Bulletin sim={sim} step={step} />
      </Panel>
    </div>
  )
}
