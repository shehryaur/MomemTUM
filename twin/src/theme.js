export const HAZARDS = [
  'flood_coast', 'flood_river', 'landslide', 'wildfire', 'liquefaction', 'hot_days',
]

export const HAZARD_LABELS = {
  flood_coast: 'Coastal flood',
  flood_river: 'River flood',
  landslide: 'Landslide',
  wildfire: 'Wildfire',
  liquefaction: 'Liquefaction (quake)',
  hot_days: 'Heat days',
}

export const HAZARD_COLORS = {
  flood_coast: '#0891b2',
  flood_river: '#2563eb',
  landslide: '#a16207',
  wildfire: '#dc2626',
  liquefaction: '#7c3aed',
  hot_days: '#ea580c',
}

export function fmt(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '–'
  return Number(n).toLocaleString('en-US')
}
