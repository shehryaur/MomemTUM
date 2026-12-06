import { useState } from 'react'
import { FOREST } from './map/markers'
import { NEW_HOMES } from './map/plan'
import { DOT_COLORS } from './map/people'
import './legend.css'

const css = (c) => c.withAlpha(1).toCssColorString()

// What the map's colours mean, with the honesty labels next to them. Collapsible; open by default.
export function Legend({ dotResidents }) {
  const [open, setOpen] = useState(true)
  return (
    <div className={`legend ${open ? 'open' : ''}`} data-testid="legend">
      <button className="legend-head" data-testid="legend-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>Legend</span><i aria-hidden="true">{open ? '–' : '+'}</i>
      </button>
      {open && (
        <ul>
          <li><i className="lg-sw" style={{ background: css(FOREST) }} /><span>vacated → rewilded</span><em className="src amber">assumption: rewilding</em></li>
          <li><i className="lg-sw" style={{ background: css(NEW_HOMES) }} /><span>new homes</span></li>
          <li>
            <i className="lg-dot" style={{ background: DOT_COLORS.calm }} /><i className="lg-dot" style={{ background: DOT_COLORS.moved }} />
            <span>each figure ≈ {dotResidents ?? '–'} residents each <small>(a picture, not a count)</small></span>
          </li>
          <li><i className="lg-fx" /><span>effects are drawn on PangeAI hazard zones <small>(illustrative)</small></span></li>
        </ul>
      )}
    </div>
  )
}
