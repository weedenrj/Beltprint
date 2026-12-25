import { names, placementItem } from './blueprint'
import { fluids, recipes } from './data'

const materials = new Set(['space-science-pack', 'pistol'])
for (const { inputs, outputs } of recipes.values())
  for (const id of [...Object.keys(inputs), ...Object.keys(outputs)])
    if (!fluids.has(id)) materials.add(id)
export const filterItems = [...materials].sort()

// The wiki uses English display names. Never form network requests from arbitrary import text.
const wikiNames: Record<string, string> = {
  'fission-reactor-equipment': 'Portable_fission_reactor',
  'personal-laser-defense-equipment': 'Personal_laser_defense',
  'discharge-defense-equipment': 'Discharge_defense',
  'long-handed-inserter': 'Long-handed_inserter',
  'stone-wall': 'Wall',
  'small-lamp': 'Lamp',
  rail: 'Straight_rail',
  'stone-path': 'Stone_brick',
  'uranium-235': 'Uranium-235',
  'uranium-238': 'Uranium-238',
  'shotgun-shell': 'Shotgun_shells',
  'piercing-shotgun-shell': 'Piercing_shotgun_shells',
  'power-armor-mk2': 'Power_armor_MK2',
  'personal-roboport-equipment': 'Personal_roboport',
  'personal-roboport-mk2-equipment': 'Personal_roboport_MK2',
  'exoskeleton-equipment': 'Exoskeleton',
  'energy-shield-equipment': 'Energy_shield',
  'energy-shield-mk2-equipment': 'Energy_shield_MK2',
  'solar-panel-equipment': 'Portable_solar_panel',
  'night-vision-equipment': 'Nightvision',
  'battery-equipment': 'Personal_battery',
  'battery-mk2-equipment': 'Personal_battery_MK2',
}
const imported =
  'flamethrower discharge-defense-remote explosive-cannon-shell uranium-cannon-shell explosive-uranium-cannon-shell cliff-explosives artillery-targeting-remote belt-immunity-equipment spidertron-remote lane-splitter infinity-chest electric-energy-interface infinity-pipe linked-chest heat-interface burner-generator loader linked-belt agricultural-science-pack agricultural-tower artillery-shell artillery-turret artillery-wagon asteroid-collector atomic-bomb big-mining-drill biochamber bioflux biolab biter-egg burner-inserter burner-mining-drill calcite carbon cargo-landing-pad cluster-grenade combat-shotgun copper-wire crusher cryogenic-plant cryogenic-science-pack deconstruction-planner defender-capsule depleted-uranium-fuel-cell destroyer-capsule distractor-capsule efficiency-module-3 electromagnetic-plant electromagnetic-science-pack filter-inserter flamethrower-ammo flamethrower-turret foundry fusion-generator fusion-reactor green-wire hazard-concrete heating-tower heavy-oil holmium-plate ice kovarex-enrichment-process land-mine light-oil lightning-collector lightning-rod metallurgic-science-pack molten-copper molten-iron nuclear-fuel nuclear-fuel-reprocessing pentapod-egg pistol poison-capsule power-switch productivity-module-3 promethium-science-pack quality-module quality-module-2 quality-module-3 rail-chain-signal rail-ramp rail-signal rail-support railgun-turret raw-fish recycler red-wire refined-hazard-concrete rocket-launcher rocket-part scrap selector-combinator shotgun signal-anything signal-each signal-everything slowdown-capsule solid-fuel space-platform-foundation space-platform-hub space-platform-starter-pack space-science-pack speed-module-3 spidertron spoilage stack-inserter steam straight-rail submachine-gun supercapacitor superconductor thruster tungsten-ore tungsten-plate turbo-splitter turbo-transport-belt turbo-underground-belt upgrade-planner uranium-fuel-cell uranium-ore uranium-processing uranium-rounds-magazine wood'.split(
    ' ',
  )
const icons = new Map<string, string>()
for (const name of new Set([
  ...names,
  ...recipes.keys(),
  ...fluids.keys(),
  ...materials,
  'blueprint',
  'blueprint-book',
  ...Object.keys(wikiNames),
  ...imported,
])) {
  const id = placementItem(name).replace(/^empty-(.+-barrel)$/, '$1')
  const file = wikiNames[id] || id[0].toUpperCase() + id.slice(1).replaceAll('-', '_')
  icons.set(
    name,
    name.startsWith('factory-')
      ? '/factorissimo/icon-' + name.at(-1) + '.png'
      : 'https://wiki.factorio.com/images/' + file + '.png',
  )
}
export const iconNames = [...icons.keys()]
export const imageURL = (name: string) => icons.get(name)
export const buildingURL = (name: string) =>
  /^factory-[123]$/.test(name) ? '/factorissimo/' + name + '.png' : undefined
