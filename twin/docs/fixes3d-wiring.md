# Wiring the 3D fix models into the twin

New files only: `src/map/fixes3d.js` (models), `src/fixSites.js` (where each fix stands + kit mapping),
`src/fixesPreview.js` + `fixes-preview.html` (standalone preview), `e2e/fixes3d.shots.mjs` (screenshots).

## TwinMap.jsx (outside the earthTurn block)

```js
import { addFixModels } from './map/fixes3d'
import { SOLUTIONS } from './hazardFixes.js'
import { fixSites } from './fixSites.js'

// 3D "How we fight it" pieces: only in Utopia, for the picked hazard. Never moves the camera on its own.
useEffect(() => {
  const s = st.current
  if (!ready || !utopia || !hazard || !SOLUTIONS[hazard] || !s.viewer) return undefined
  s.fixes = addFixModels(s.viewer, { hazard, fixes: SOLUTIONS[hazard], sites: fixSites(hazard, data) })
  return () => { s.fixes?.destroy(); s.fixes = null }
}, [hazard, utopia, ready, data]) // eslint-disable-line react-hooks/exhaustive-deps
```

and in the `window.__twin = { ... }` hook add one line so the panel can reach it:

```js
focusFix: (name) => st.current.fixes?.focus(name),
```

## Solutions.jsx (click a card -> fly to that fix and highlight it)

```jsx
<article ... onClick={() => utopia && window.__twin?.focusFix?.(s.name)} style={{ cursor: utopia ? 'pointer' : undefined }}>
```

## Notes

- Fixes are keyed by hazard + name. A fix with no row in `FIX_KINDS` (fixSites.js) still draws: its own `kind`
  (if it is a kit name) or a keyword guess picks the kit, and it is placed as an idea.
- In-plan fixes stand at the plan's `projects.json` points of their type. Ideas stand by a stated rule and their first
  label shows it, starting "assumption:". `fixSites()` returns `idea` and `assumption` per fix for the panel.
- The pieces are drawn about 1.8x the kit size (`S` in fixes3d.js) so they read from the camera: a picture scale.
- Earth-fx colour grade (hazard effect playing) is drawn over the models too.
- Preview: `VITE_ARCGIS_KEY= VITE_CESIUM_ION_TOKEN= npx vite --port 5241 --strictPort`, open `/fixes-preview.html`,
  or `HEADED=1 GPU=1 node e2e/fixes3d.shots.mjs` for the screenshots.
