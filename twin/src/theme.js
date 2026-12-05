export const KIND_ORDER = ['homes', 'shelter', 'solar', 'wind', 'transit', 'park', 'firebreak']

export const KIND_LABELS = {
  homes: 'Homes',
  shelter: 'Quake shelter',
  solar: 'Rooftop solar',
  wind: 'Wind turbine',
  transit: 'Tram / transit',
  park: 'Park (rewilded)',
  firebreak: 'Fire-break belt',
}

export const KIND_COLORS = {
  homes: '#5eead4',
  shelter: '#f59e0b',
  solar: '#facc15',
  wind: '#60a5fa',
  transit: '#c084fc',
  park: '#4ade80',
  firebreak: '#fb923c',
}

export const HAZARD_ORDER = [
  'landslide', 'wildfire', 'flood_river', 'flood_coast',
  'liquefaction', 'quake_pga', 'hot_days',
]

export const HAZARD_LABELS = {
  landslide: 'Landslide',
  wildfire: 'Wildfire',
  flood_river: 'River flood',
  flood_coast: 'Coastal flood',
  liquefaction: 'Liquefaction',
  quake_pga: 'Earthquake (PGA)',
  hot_days: 'Heat',
}

export const HAZARD_COLORS = {
  landslide: '#a16207',
  wildfire: '#ef4444',
  flood_river: '#3b82f6',
  flood_coast: '#06b6d4',
  liquefaction: '#8b5cf6',
  quake_pga: '#f43f5e',
  hot_days: '#f97316',
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '')
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ]
}

export function withAlpha(hex, alpha) {
  return [...hexToRgb(hex), alpha]
}

export function fmt(n) {
  if (n === null || n === undefined) return '–'
  return Number(n).toLocaleString('en-US')
}
