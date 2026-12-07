// "How we fight it": solutions per hazard. Keys match HAZARDS in theme.js (quake = 'liquefaction').
// inPlan: true  -> the agents' adopted plan places it (source = the measure `type` in
//                  twin/public/layers/projects.json, rules from mayors/prompts/*.md).
// inPlan: false -> an idea we propose that the plan does not place (source = the rule it grows from, if any).
// No figures here on purpose: numbers live in the repo data and the side panel.
const P = 'twin/public/layers/projects.json'

export const WHEN = {
  prevent: { label: 'Prevents', hint: 'before it hits' },
  protect: { label: 'Protects', hint: 'while it hits' },
  recover: { label: 'Recovers', hint: 'after it hits' },
}

export const SOLUTIONS = {
  flood_coast: [
    { name: 'Living shoreline', what: 'Dunes, wetland and a raised promenade in front of homes that stay.', mayor: 'Gardener', when: 'prevent', inPlan: true, source: `${P} · living_shoreline` },
    { name: 'Tide alerts and sirens', what: 'Gauges and sirens give a window to lock down and walk out.', mayor: 'Neighbour', when: 'protect', inPlan: true, source: `${P} · flood_warning` },
    { name: 'Shelters on safe ground', what: 'Signed evacuation routes lead to shelters above the water.', mayor: 'Planner', when: 'protect', inPlan: true, source: `${P} · shelters_and_routes` },
    { name: 'Looped lifelines', what: 'Water and power loop around the flooded edge so hospitals and schools stay connected.', mayor: 'Engineer', when: 'recover', inPlan: true, source: `${P} · lifeline_redundancy` },
    { name: 'Vertical evacuation towers', what: 'Raised shelter decks on the flat port strip where there is no hill to run to.', mayor: 'Neighbour', when: 'protect', inPlan: false, source: 'idea · mayors/prompts/neighbour.md N8' },
    { name: "Tsunami forest belt", what: "A wide native forest and park band behind the beach slows tsunami surges and storm waves, and is a place to walk.", mayor: "Gardener", when: "protect", inPlan: false, source: "idea \u00b7 precedent: https://www.holcimfoundation.org/Projects/sustainable-post-tsunami-reconstruction-master-plan" },
  ],
  flood_river: [
    { name: 'Quebradas as green ravines', what: 'Restored channels and culverts so storm water has a path instead of a street.', mayor: 'Gardener', when: 'prevent', inPlan: true, source: `${P} · quebrada_drainage` },
    { name: 'River gauges and sirens', what: 'Upstream gauges and a weather station buy time to evacuate.', mayor: 'Neighbour', when: 'protect', inPlan: true, source: `${P} · flood_warning` },
    { name: 'Looped lifelines', what: 'Duplicate the water and power links whose failure costs most.', mayor: 'Engineer', when: 'recover', inPlan: true, source: `${P} · lifeline_redundancy` },
    { name: 'Floodplain parks', what: 'Vacated riverside land becomes public space that can safely flood.', mayor: 'Planner', when: 'prevent', inPlan: false, source: 'idea · mayors/prompts/planner.md P8, P9' },
    { name: "Sunken plazas that flood", what: "Neighbourhood courts dip below street level: sports grounds on dry days, holding basins for hill runoff in downpours.", mayor: "Planner", when: "protect", inPlan: false, source: "idea \u00b7 precedent: https://www.urbanisten.nl/work/benthemplein" },
    { name: "Trash wheel at quebrada mouths", what: "A solar and current-powered debris wheel at each major quebrada outlet catches rubbish and branches so culverts do not clog and flood.", mayor: "Engineer", when: "protect", inPlan: false, source: "idea \u00b7 precedent: https://en.wikipedia.org/wiki/Mr._Trash_Wheel" },
  ],
  landslide: [
    { name: 'Native roots on the slope', what: 'Fire-resistant native vegetation replaces exotic plantations and its roots hold the soil.', mayor: 'Gardener', when: 'prevent', inPlan: true, source: `${P} · native_fire_belt` },
    { name: 'Slope stabilisation', what: 'Retaining walls, soil nailing and slope drainage where homes stay.', mayor: 'Engineer', when: 'prevent', inPlan: true, source: `${P} · slope_stabilisation` },
    { name: 'Rain-threshold alerts', what: 'Slope sensors trigger evacuation before the ground moves.', mayor: 'Neighbour', when: 'protect', inPlan: true, source: `${P} · landslide_monitoring` },
    { name: 'Quebrada drainage', what: 'Restored channels carry water off the hillside before it saturates the soil.', mayor: 'Gardener', when: 'prevent', inPlan: true, source: `${P} · quebrada_drainage` },
    { name: 'Rewild what we vacate', what: 'Homes moved off the worst slopes give the land back to native forest.', mayor: 'Planner', when: 'recover', inPlan: true, source: 'twin/public/layers/projects.json · land_use native_forest' },
    { name: "Green ring above the barrios", what: "A planted garden belt along the upper cerro edge marks where building stops, holds the soil and gives neighbours a shared park.", mayor: "Planner", when: "prevent", inPlan: false, source: "idea \u00b7 precedent: https://www.leekuanyewworldcityprize.gov.sg/resource/resources/circumvent-garden/" },
  ],
  wildfire: [
    { name: 'Native fire belts', what: 'Fire-resistant native plants replace pine and eucalyptus at the urban edge.', mayor: 'Gardener', when: 'prevent', inPlan: true, source: `${P} · native_fire_belt` },
    { name: 'Ember-proof homes', what: 'Non-combustible roofs, ember-proof vents and clean gutters; no vegetation cleared.', mayor: 'Gardener', when: 'protect', inPlan: true, source: `${P} · defensible_space` },
    { name: 'Fire cameras and sirens', what: 'Early detection and alarms that reach every household.', mayor: 'Neighbour', when: 'protect', inPlan: true, source: `${P} · fire_detection` },
    { name: 'Signed escape routes', what: 'Shelters and evacuation routes on safe ground.', mayor: 'Planner', when: 'protect', inPlan: true, source: `${P} · shelters_and_routes` },
    { name: 'Goat grazing fuel breaks', what: 'Community herds keep the dry grass short along the hill edge.', mayor: 'Neighbour', when: 'prevent', inPlan: false, source: 'idea · mayors/prompts/neighbour.md N6' },
    { name: "Vineyard and orchard firebreak", what: "Ring the upper streets with irrigated vines and fruit trees, a green belt that slows fire and feeds neighbours.", mayor: "Gardener", when: "prevent", inPlan: false, source: "idea \u00b7 precedent: https://agriculture.ec.europa.eu/media/stories/vineyards-wildfire-prevention_en" },
  ],
  liquefaction: [
    { name: 'Seismic retrofit', what: 'Strengthen existing homes to Chilean seismic regulation; moving people cannot lower a quake.', mayor: 'Engineer', when: 'protect', inPlan: true, source: `${P} · seismic_retrofit` },
    { name: 'Looped lifelines', what: 'Water, power and links to hospitals and schools keep working after the shaking.', mayor: 'Engineer', when: 'recover', inPlan: true, source: `${P} · lifeline_redundancy` },
    { name: 'Shelters and drill routes', what: 'Shelters on firm ground and regular evacuation drills.', mayor: 'Neighbour', when: 'protect', inPlan: true, source: `${P} · shelters_and_routes` },
    { name: 'Base isolation for key buildings', what: 'Hospitals and schools sit on isolators so they keep running.', mayor: 'Engineer', when: 'protect', inPlan: false, source: 'idea · mayors/prompts/engineer.md E4' },
    { name: 'Community relief stockpiles', what: 'Neighbourhood centres hold water, food and tools for the first days.', mayor: 'Neighbour', when: 'recover', inPlan: false, source: 'idea · mayors/prompts/neighbour.md N3' },
    { name: "Cardboard-tube community hall", what: "A light, quick hall of cardboard tubes and timber gives neighbours a place to meet while damaged halls are rebuilt.", mayor: "Neighbour", when: "recover", inPlan: false, source: "idea \u00b7 precedent: https://shigerubanarchitects.com/works/cultural/cardboard-cathedral/" },
  ],
  hot_days: [
    { name: 'Cool city kit', what: 'Shade trees, cool roofs, water points and cooling centres on every populated tile.', mayor: 'Gardener', when: 'protect', inPlan: true, source: `${P} · cool_city` },
    { name: 'Shade corridors along quebradas', what: 'Tree-lined ravine paths give cool walking routes between hill and port.', mayor: 'Gardener', when: 'prevent', inPlan: false, source: 'idea · mayors/prompts/gardener.md G8' },
    { name: 'Public space as cool refuge', what: 'Open squares and parks double as shaded places to wait out a heat day.', mayor: 'Planner', when: 'protect', inPlan: false, source: 'idea · mayors/prompts/planner.md P8' },
    { name: 'Neighbour check-in network', what: 'Neighbours visit older and isolated people on heat days.', mayor: 'Neighbour', when: 'protect', inPlan: false, source: 'idea · mayors/prompts/neighbour.md N6' },
    { name: "Cool-painted steps and murals", what: "Reflective paint on steps, plazas and lanes bounces sun away, and local muralists turn the pale surfaces into art.", mayor: "Engineer", when: "prevent", inPlan: false, source: "idea \u00b7 precedent: https://1001smartcities.org/projects/la-cool-pavement/" },
    { name: "Wind-catcher towers", what: "Tall roof scoops catch breezes and push them through homes, cooling rooms without electricity, even where no air conditioner exists.", mayor: "Engineer", when: "protect", inPlan: false, source: "idea \u00b7 precedent: https://en.wikipedia.org/wiki/Windcatcher" },
  ],
}
