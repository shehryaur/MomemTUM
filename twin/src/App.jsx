import { useCallback, useEffect, useMemo, useState } from 'react'
import { loadTwinData } from './data'
import TwinMap from './TwinMap'
import Controls from './Controls'
import Details from './Details'
import { HAZARD_ORDER, KIND_ORDER, fmt } from './theme'

export default function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [activeHazards, setActiveHazards] = useState(
    () => new Set(['landslide', 'wildfire']),
  )
  const [visibleKinds, setVisibleKinds] = useState(() => new Set(KIND_ORDER))
  const [selectedId, setSelectedId] = useState(null)

  useEffect(() => {
    loadTwinData()
      .then(setData)
      .catch((e) => setError(String(e)))
  }, [])

  const selected = useMemo(
    () => data?.blocks.features.find((f) => f.id === selectedId) ?? null,
    [data, selectedId],
  )

  const stats = useMemo(() => {
    if (!data) return null
    let residents = 0
    let built = 0
    let homesInHazard = 0
    for (const f of data.blocks.features) {
      residents += f.properties.residents
      built += f.properties.built_m2
      if (
        f.properties.kind === 'homes' &&
        HAZARD_ORDER.some(
          (h) =>
            h !== 'quake_pga' &&
            activeHazards.has(h) &&
            f.properties.hazards[h],
        )
      ) {
        homesInHazard += 1
      }
    }
    return { residents, built, homesInHazard }
  }, [data, activeHazards])

  const toggleHazard = useCallback((h) => {
    setActiveHazards((prev) => {
      const next = new Set(prev)
      next.has(h) ? next.delete(h) : next.add(h)
      return next
    })
  }, [])

  const toggleKind = useCallback((k) => {
    setVisibleKinds((prev) => {
      const next = new Set(prev)
      next.has(k) ? next.delete(k) : next.add(k)
      return next
    })
  }, [])

  const select = useCallback((f) => setSelectedId(f.id), [])
  const close = useCallback(() => setSelectedId(null), [])

  if (error) {
    return (
      <div className="boot boot-error">
        <h1>MomenTUM twin</h1>
        <p>Could not load twin data.</p>
        <pre>{error}</pre>
        <p className="note">
          Run <code>npm run data:synthetic</code> to generate the demo files.
        </p>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="boot">
        <h1>MomenTUM twin</h1>
        <p>Loading Valparaíso…</p>
      </div>
    )
  }

  return (
    <div className="app">
      <TwinMap
        data={data}
        activeHazards={activeHazards}
        visibleKinds={visibleKinds}
        selectedId={selectedId}
        onSelect={select}
      />

      <Controls
        activeHazards={activeHazards}
        onToggleHazard={toggleHazard}
        visibleKinds={visibleKinds}
        onToggleKind={toggleKind}
        zones={data.zones}
        today={data.today}
      />

      <Details feature={selected} onClose={close} />

      <div className="stats">
        <div>
          <b>{fmt(stats.residents)}</b>
          <span>residents placed</span>
        </div>
        <div>
          <b>{fmt(stats.built)}</b>
          <span>m² built</span>
        </div>
        <div>
          <b>{data.blocks.features.length}</b>
          <span>projects</span>
        </div>
        <div className={stats.homesInHazard ? 'warn' : 'ok'}>
          <b>{stats.homesInHazard}</b>
          <span>homes in active location hazard</span>
        </div>
      </div>
    </div>
  )
}
