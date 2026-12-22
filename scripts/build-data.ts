#!/usr/bin/env bun
/**
 * Converts ./dump (see dump-game-data.ts) into the app's data:
 *   src/lib/generated/pedia.json     items, fluids, recipes, technologies, groups, search index
 *   src/lib/generated/techtree.json  precomputed tech tree layout (elkjs, layered, top-down)
 *   static/icons/<dir>/<name>.webp   icons used by the app (ImageMagick `mogrify`)
 */
import { $ } from 'bun';
import ELK from 'elkjs/lib/elk.bundled.js';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { join, resolve } from 'node:path';
import type {
	Amount,
	Crafter,
	Effect,
	Group,
	GroupEntry,
	Item,
	ItemKind,
	Pedia,
	Quality,
	QualityStat,
	Recipe,
	SearchEntry,
	Source,
	StatFormat,
	SurfaceCondition,
	Tech,
	TechCost,
	TechTreeLayout,
	TechTrigger
} from '../src/lib/types';

const ROOT = resolve(import.meta.dir, '..');
const DUMP = join(ROOT, 'dump');
const GEN = join(ROOT, 'src/lib/generated');
const ICONS = join(ROOT, 'static/icons');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Proto = Record<string, any>;

/** Lua empty tables are dumped as {} rather than []; normalise list fields. */
function arr<T = any>(v: unknown): T[] {
	return Array.isArray(v) ? (v as T[]) : [];
}

const raw: Record<string, Record<string, Proto>> = JSON.parse(
	readFileSync(join(DUMP, 'data-raw-dump.json'), 'utf8')
);
const info = JSON.parse(readFileSync(join(DUMP, 'info.json'), 'utf8')) as { version: string };

/** Values the game computes at runtime (scripts/export-mod). */
const EXPORT_FILE = join(DUMP, 'factoriopedia-export.json');
if (!existsSync(EXPORT_FILE)) {
	throw new Error(
		`${EXPORT_FILE} is missing: run \`bun run dump\` again (dumps made before it existed lack it)`
	);
}
const exported = JSON.parse(readFileSync(EXPORT_FILE, 'utf8')) as {
	item_weights: Record<string, number>;
	qualities?: { name: string; level: number }[];
	stats?: Record<string, { key: string; values: (number | string)[] }[]>;
	errors?: string[] | Record<string, never>;
};
if (!exported.qualities || !exported.stats) {
	throw new Error(`${EXPORT_FILE} has no quality stats: run \`bun run dump\` again`);
}
if (Array.isArray(exported.errors) && exported.errors.length) {
	console.warn('export mod errors:', exported.errors.join('; '));
}
const ROCKET_LIFT_WEIGHT: number = raw['utility-constants'].default.default_rocket_lift_weight;

/** Items that fit in one rocket. The small epsilon absorbs float error in derived weights (1e6 / 3333.33...). */
function rocketCapacity(weight: number | undefined): number | undefined {
	return weight ? Math.floor(ROCKET_LIFT_WEIGHT / weight + 1e-6) : undefined;
}

// ---------------------------------------------------------------- locale

type LocaleDump = { names: Record<string, string>; descriptions?: Record<string, string> };
function loadLocale(type: string): LocaleDump {
	const f = join(DUMP, `${type}-locale.json`);
	return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : { names: {} };
}
const L = {
	item: loadLocale('item'),
	fluid: loadLocale('fluid'),
	recipe: loadLocale('recipe'),
	technology: loadLocale('technology'),
	entity: loadLocale('entity'),
	tile: loadLocale('tile'),
	itemGroup: loadLocale('item-group'),
	spaceLocation: loadLocale('space-location'),
	surface: loadLocale('surface'),
	surfaceProperty: loadLocale('surface-property'),
	quality: loadLocale('quality'),
	ammoCategory: loadLocale('ammo-category'),
	asteroidChunk: loadLocale('asteroid-chunk')
};

/** [section] key=value strings from the English .cfg files (later mods override earlier ones). */
function loadCfgSection(section: string): Record<string, string> {
	const out: Record<string, string> = {};
	const base = join(DUMP, 'locale');
	for (const mod of ['core', 'base', 'elevated-rails', 'quality', 'recycler', 'space-age']) {
		const dir = join(base, mod);
		if (!existsSync(dir)) continue;
		for (const f of readdirSync(dir).filter((f) => f.endsWith('.cfg'))) {
			let current = '';
			for (const line of readFileSync(join(dir, f), 'utf8').split(/\r?\n/)) {
				const s = line.match(/^\[(.+)\]\s*$/);
				if (s) {
					current = s[1];
					continue;
				}
				if (current !== section) continue;
				const kv = line.match(/^([^=;#]+)=(.*)$/);
				if (kv) out[kv[1].trim()] = kv[2];
			}
		}
	}
	return out;
}
const modifierText = loadCfgSection('modifier-description');

function fill(template: string, ...args: string[]): string {
	return template.replace(/__(\d+)__/g, (_, i) => args[Number(i) - 1] ?? '');
}

/** Strips Factorio rich text tags such as [item=iron-plate] and [color=red]...[/color]. */
function plain(s: string | undefined): string | undefined {
	if (!s) return undefined;
	return s
		.replace(
			/\[(item|fluid|entity|recipe|technology|virtual-signal|planet|space-location|tile|img)=[^\]]*\]\s?/g,
			''
		)
		.replace(/\[\/?(color|font)[^\]]*\]/g, '')
		.replace(/\\n/g, '\n')
		.trim();
}

// ---------------------------------------------------------------- icons

/** Icons the app references, as "<dir>/<name>". Converted at the end. */
const usedIcons = new Set<string>();
function icon(dir: string, name: string): string {
	usedIcons.add(`${dir}/${name}`);
	return `icons/${dir}/${name}.webp`;
}

// ---------------------------------------------------------------- quality stats

/**
 * Stats exported by scripts/export-mod. Labels follow the game's tooltip strings
 * (core.cfg [description]) where it has one.
 */
const STAT_DEFS: Record<string, { label: string; format: StatFormat }> = {
	module_speed: { label: 'Speed', format: 'signedPercent' },
	module_productivity: { label: 'Productivity', format: 'signedPercent' },
	module_consumption: { label: 'Energy consumption', format: 'signedPercent' },
	module_pollution: { label: 'Pollution', format: 'signedPercent' },
	module_quality: { label: 'Quality', format: 'signedPercent' },
	durability: { label: 'Durability', format: 'number' },
	science_capacity: { label: 'Science capacity', format: 'percent' },
	inventory_size_bonus: { label: 'Inventory size bonus', format: 'number' },
	grid_size: { label: 'Equipment grid size', format: 'text' },
	fuel_acceleration: { label: 'Vehicle acceleration', format: 'percent' },
	fuel_top_speed: { label: 'Vehicle top speed', format: 'percent' },
	spoil_time: { label: 'Spoil time', format: 'seconds' },
	health: { label: 'Health', format: 'number' },
	crafting_speed: { label: 'Crafting speed', format: 'number' },
	research_speed: { label: 'Research speed', format: 'number' },
	science_pack_drain: { label: 'Science pack drain', format: 'percent' },
	mining_speed: { label: 'Mining speed', format: 'number' },
	mining_area: { label: 'Mining area', format: 'area' },
	resource_drain: { label: 'Resource drain', format: 'percent' },
	module_slots: { label: 'Module slots', format: 'number' },
	distribution_efficiency: { label: 'Distribution efficiency', format: 'percent' },
	beacon_area: { label: 'Supply area', format: 'area' },
	energy_usage: { label: 'Max. consumption', format: 'power' },
	energy_production: { label: 'Power output', format: 'power' },
	energy_capacity: { label: 'Energy capacity', format: 'energy' },
	input_flow_limit: { label: 'Max input', format: 'power' },
	output_flow_limit: { label: 'Max output', format: 'power' },
	supply_area: { label: 'Supply area', format: 'area' },
	wire_reach: { label: 'Wire reach', format: 'number' },
	rotation_speed: { label: 'Rotation speed', format: 'degPerSecond' },
	belt_speed: { label: 'Belt speed', format: 'perSecond' },
	storage_size: { label: 'Storage size', format: 'number' },
	fluid_capacity: { label: 'Storage volume', format: 'number' },
	pumping_speed: { label: 'Pumping speed', format: 'perSecond' },
	radar_coverage: { label: 'Radar coverage distance', format: 'chunks' },
	radar_scan: { label: 'Scanning distance', format: 'chunks' },
	range: { label: 'Range', format: 'number' },
	shooting_speed: { label: 'Shooting speed', format: 'perSecond' },
	robot_energy: { label: 'Energy capacity', format: 'energy' },
	max_speed: { label: 'Max speed', format: 'kmh' },
	arm_count: { label: 'Arms', format: 'number' },
	shield: { label: 'Shield hitpoints', format: 'number' },
	movement_bonus: { label: 'Movement bonus', format: 'signedPercent' },
	inventory_bonus: { label: 'Inventory size bonus', format: 'number' },
	solar_power: { label: 'Solar panel power', format: 'power' },
	power_output: { label: 'Power output', format: 'power' },
	battery_capacity: { label: 'Battery capacity', format: 'energy' },
	energy_consumption: { label: 'Consumption', format: 'power' }
};

/** Engine values carry float noise (389999.9857 for 390 kW); keep 6 significant digits. */
const tidy = (v: number | string) => (typeof v === 'number' ? +v.toPrecision(6) : v);

function statsOf(item: string): QualityStat[] | undefined {
	const list = exported.stats![item];
	if (!list?.length) return undefined;
	return list.map(({ key, values }) => {
		const def = STAT_DEFS[key];
		if (!def) throw new Error(`unknown stat "${key}" from the export mod: add it to STAT_DEFS`);
		return { key, ...def, values: values.map(tidy) };
	});
}

function cssColor(c: unknown): string {
	const [r, g, b] = Array.isArray(c) ? c : [(c as Proto).r, (c as Proto).g, (c as Proto).b];
	const scale = Math.max(r, g, b) > 1 ? 1 : 255;
	return `rgb(${Math.round(r * scale)} ${Math.round(g * scale)} ${Math.round(b * scale)})`;
}

const qualities: Quality[] = exported.qualities.map(({ name, level }) => {
	icon('quality', name);
	return {
		name,
		level,
		title: L.quality.names[name] ?? name,
		color: cssColor(raw.quality[name]?.color ?? [1, 1, 1])
	};
});

// ---------------------------------------------------------------- items & fluids

const ITEM_TYPES = [
	'item',
	'ammo',
	'capsule',
	'gun',
	'item-with-entity-data',
	'module',
	'tool',
	'armor',
	'repair-tool',
	'rail-planner',
	'spidertron-remote',
	'selection-tool',
	'blueprint',
	'blueprint-book',
	'deconstruction-item',
	'upgrade-item',
	'copy-paste-tool',
	'space-platform-starter-pack',
	'item-with-label',
	'item-with-inventory',
	'item-with-tags'
];

const subgroups = raw['item-subgroup'];
const itemGroups = raw['item-group'];

const items: Record<string, Item> = {};
const fluids: Record<string, Item> = {};
const skipped: string[] = [];

function isExcluded(p: Proto): boolean {
	const flags: string[] = arr(p.flags);
	return (
		Boolean(p.hidden) ||
		Boolean(p.parameter) ||
		flags.includes('only-in-cursor') ||
		flags.includes('spawnable')
	);
}

function groupOf(subgroup: string | undefined): string {
	return (subgroup && subgroups[subgroup]?.group) || 'other';
}

for (const type of ITEM_TYPES) {
	for (const [name, p] of Object.entries(raw[type] ?? {})) {
		if (isExcluded(p)) {
			skipped.push(`${type}/${name}`);
			continue;
		}
		const subgroup = p.subgroup ?? 'other';
		const weight: number | undefined = exported.item_weights[name] ?? p.weight;
		items[name] = {
			kind: 'item',
			name,
			type,
			title: L.item.names[name] ?? name,
			description: plain(L.item.descriptions?.[name]),
			group: groupOf(subgroup),
			subgroup,
			order: p.order ?? '',
			stackSize: p.stack_size,
			weight,
			rocketCapacity: rocketCapacity(weight),
			stats: statsOf(name),
			fuelValue: p.fuel_value,
			fuelCategories: arr(p.fuel_categories).length
				? arr(p.fuel_categories)
				: p.fuel_category
					? [p.fuel_category]
					: undefined,
			spoilTicks: p.spoil_ticks,
			spoilResult: p.spoil_result,
			burntResult: p.burnt_result,
			plantResult: p.plant_result,
			producedBy: [],
			consumedBy: [],
			unlockedBy: [],
			sources: []
		};
		icon('item', name);
	}
}

for (const [name, p] of Object.entries(raw.fluid)) {
	if (isExcluded(p)) {
		skipped.push(`fluid/${name}`);
		continue;
	}
	const subgroup = p.subgroup ?? 'fluid';
	fluids[name] = {
		kind: 'fluid',
		name,
		type: 'fluid',
		title: L.fluid.names[name] ?? name,
		description: plain(L.fluid.descriptions?.[name]),
		group: groupOf(subgroup),
		subgroup,
		order: p.order ?? '',
		fuelValue: p.fuel_value,
		defaultTemperature: p.default_temperature,
		maxTemperature: p.max_temperature,
		producedBy: [],
		consumedBy: [],
		unlockedBy: [],
		sources: []
	};
	icon('fluid', name);
}

function lookup(kind: ItemKind, name: string): Item | undefined {
	return kind === 'fluid' ? fluids[name] : items[name];
}

// ---------------------------------------------------------------- crafters

const crafters: Record<string, Crafter> = {};
const crafterCategories: Record<string, string[]> = {};
/** entity name -> item placing it */
const placedBy: Record<string, string> = {};
for (const it of Object.keys(items)) {
	const p = ITEM_TYPES.map((t) => raw[t]?.[it]).find(Boolean)!;
	if (p.place_result) placedBy[p.place_result] = it;
}

for (const [type, protos] of Object.entries(raw)) {
	if (type === 'god-controller') continue;
	for (const [name, p] of Object.entries(protos)) {
		if (!p || typeof p !== 'object' || !arr(p.crafting_categories).length) continue;
		if (p.hidden) continue;
		const item = placedBy[name];
		crafters[name] = {
			name,
			title: (item && items[item]?.title) || L.entity.names[name] || name,
			icon: item ? icon('item', item) : icon('entity', name),
			speed: p.crafting_speed ?? 1,
			item
		};
		crafterCategories[name] = p.crafting_categories;
		if (item)
			items[item].crafter = { speed: p.crafting_speed ?? 1, categories: p.crafting_categories };
	}
}

// ---------------------------------------------------------------- surfaces

const surfaceProps = raw['surface-property'];
const UNITS: Record<string, string> = {
	pressure: 'hPa',
	gravity: 'm/s²',
	'magnetic-field': 'μT',
	'solar-power': '%',
	'day-night-cycle': 'min'
};

const surfaces: Pedia['surfaces'] = {};
const surfaceValues: Record<string, Record<string, number>> = {};
function surfaceValuesOf(props: Record<string, number> | undefined): Record<string, number> {
	const out: Record<string, number> = {};
	for (const [k, def] of Object.entries(surfaceProps)) out[k] = props?.[k] ?? def.default_value;
	return out;
}
for (const [name, p] of Object.entries(raw.planet)) {
	if (p.hidden) continue;
	surfaces[name] = {
		title: L.spaceLocation.names[name] ?? name,
		icon: icon('space-location', name)
	};
	surfaceValues[name] = surfaceValuesOf(p.surface_properties);
}
for (const [name, p] of Object.entries(raw.surface ?? {})) {
	surfaces[name] = { title: L.surface.names[name] ?? name, icon: icon('surface', name) };
	surfaceValues[name] = surfaceValuesOf(p.surface_properties);
}

function surfaceConditions(raw: unknown): SurfaceCondition[] | undefined {
	const conds = arr<Proto>(raw);
	if (!conds.length) return undefined;
	return conds.map((c) => ({
		property: c.property,
		title: L.surfaceProperty.names[c.property] ?? c.property,
		unit: UNITS[c.property] ?? '',
		min: c.min,
		max: c.max
	}));
}

function allowedSurfaces(conds: SurfaceCondition[] | undefined): string[] | undefined {
	if (!conds) return undefined;
	return Object.keys(surfaceValues).filter((s) =>
		conds.every((c) => {
			const v = surfaceValues[s][c.property];
			return (c.min === undefined || v >= c.min) && (c.max === undefined || v <= c.max);
		})
	);
}

// ---------------------------------------------------------------- recipes

function toAmount(r: Proto, isResult: boolean): Amount {
	const a: Amount = {
		kind: r.type === 'fluid' ? 'fluid' : 'item',
		name: r.name,
		amount: r.amount ?? 1
	};
	if (isResult) {
		if (r.extra_count_fraction) a.extra = r.extra_count_fraction;
		let p: number | undefined = r.independent_probability ?? r.probability;
		if (r.shared_probability) p = r.shared_probability.max - r.shared_probability.min;
		if (p !== undefined && p < 1) a.probability = Math.round(p * 1e6) / 1e6;
		if (r.amount_min !== undefined) a.amount = (r.amount_min + r.amount_max) / 2;
	}
	if (r.temperature !== undefined) a.temperature = r.temperature;
	if (r.minimum_temperature !== undefined) a.minTemperature = r.minimum_temperature;
	if (r.maximum_temperature !== undefined) a.maxTemperature = r.maximum_temperature;
	return a;
}

const recipes: Record<string, Recipe> = {};
for (const [name, p] of Object.entries(raw.recipe)) {
	if (p.parameter) continue;
	const categories: string[] = arr(p.categories).length
		? arr(p.categories)
		: p.category
			? [p.category]
			: ['crafting'];
	const recycling = categories.includes('recycling');
	if (p.hidden && !recycling) {
		skipped.push(`recipe/${name}`);
		continue;
	}
	const ingredients = arr(p.ingredients).map((r: Proto) => toAmount(r, false));
	const products = arr(p.results).map((r: Proto) => toAmount(r, true));
	if ([...ingredients, ...products].some((a) => !lookup(a.kind, a.name))) {
		skipped.push(`recipe/${name} (unknown item)`);
		continue;
	}

	let main: Amount | undefined;
	if (typeof p.main_product === 'string' && p.main_product !== '') {
		main = products.find((a: Amount) => a.name === p.main_product);
	} else if (p.main_product === undefined && products.length === 1) {
		main = products[0];
	}
	const mainItem = main && lookup(main.kind, main.name);
	const subgroup: string = p.subgroup ?? mainItem?.subgroup ?? 'other';

	const conds = surfaceConditions(p.surface_conditions);
	const madeIn = Object.keys(crafters).filter((c) => {
		if (c === 'character' && p.hide_from_player_crafting) return false;
		return crafterCategories[c].some((cat) => categories.includes(cat));
	});

	recipes[name] = {
		name,
		title: L.recipe.names[name] ?? mainItem?.title ?? name,
		description: plain(L.recipe.descriptions?.[name]),
		time: p.energy_required ?? 0.5,
		categories,
		ingredients,
		products,
		group: groupOf(subgroup),
		subgroup,
		order: p.order ?? mainItem?.order ?? '',
		enabled: p.enabled ?? true,
		unlockedBy: [],
		madeIn,
		allowProductivity: Boolean(p.allow_productivity),
		surfaceConditions: conds,
		allowedOn: allowedSurfaces(conds),
		recycling: recycling || undefined
	};
	icon('recipe', name);

	if (recycling) {
		for (const a of ingredients) {
			const it = lookup(a.kind, a.name);
			if (it && !it.recycledBy) it.recycledBy = name;
		}
		continue;
	}
	for (const a of products) {
		const it = lookup(a.kind, a.name)!;
		if (!it.producedBy.includes(name)) it.producedBy.push(name);
	}
	for (const a of ingredients) {
		const it = lookup(a.kind, a.name)!;
		if (!it.consumedBy.includes(name)) it.consumedBy.push(name);
	}
}

// ---------------------------------------------------------------- sources

function addSource(kind: ItemKind, name: string, s: Source) {
	const it = lookup(kind, name);
	if (it && !it.sources.some((x) => x.entity === s.entity && x.kind === s.kind)) it.sources.push(s);
}

function minableResults(m: Proto | undefined): Amount[] {
	if (!m) return [];
	if (arr(m.results).length) return arr(m.results).map((r: Proto) => toAmount(r, true));
	if (m.result) return [{ kind: 'item', name: m.result, amount: m.count ?? 1 }];
	return [];
}

for (const [name, p] of Object.entries(raw.resource)) {
	for (const r of minableResults(p.minable)) {
		addSource(r.kind, r.name, {
			kind: 'mining',
			entity: name,
			title: L.entity.names[name] ?? name,
			icon: icon('entity', name),
			amount: r.amount,
			time: p.minable.mining_time,
			requiredFluid: p.minable.required_fluid
				? { name: p.minable.required_fluid, amount: p.minable.fluid_amount ?? 0 }
				: undefined
		});
	}
}
for (const [name, p] of Object.entries(raw.plant ?? {})) {
	for (const r of minableResults(p.minable)) {
		addSource(r.kind, r.name, {
			kind: 'harvest',
			entity: name,
			title: L.entity.names[name] ?? name,
			icon: icon('entity', name),
			amount: r.amount,
			time: p.minable.mining_time
		});
	}
}
for (const [name, p] of Object.entries(raw.tile)) {
	if (!p.fluid || p.hidden) continue;
	addSource('fluid', p.fluid, {
		kind: 'pump',
		entity: name,
		title: L.tile.names[name] ?? name,
		icon: icon('tile', name)
	});
}
for (const [name, p] of Object.entries(raw['asteroid-chunk'] ?? {})) {
	for (const r of minableResults(p.minable)) {
		addSource(r.kind, r.name, {
			kind: 'asteroid',
			entity: name,
			title: L.asteroidChunk.names[name] ?? name,
			icon: icon('asteroid-chunk', name)
		});
	}
}

// ---------------------------------------------------------------- technologies

function pct(v: number): string {
	const n = Math.round(v * 1000) / 10;
	return `${n}%`;
}

/** Modifiers whose value is an absolute number, not a fraction shown as percent. */
const ABSOLUTE_MODIFIERS = new Set([
	'inserter-stack-size-bonus',
	'bulk-inserter-capacity-bonus',
	'maximum-following-robots-count',
	'worker-robot-storage',
	'character-logistic-trash-slots',
	'character-inventory-slots-bonus',
	'character-health-bonus',
	'belt-stack-size-bonus',
	'max-cargo-bay-unloading-distance',
	'cargo-landing-pad-count'
]);

function effectOf(e: Proto): Effect {
	switch (e.type) {
		case 'unlock-recipe':
			return { type: 'unlock-recipe', recipe: e.recipe };
		case 'ammo-damage': {
			const t = modifierText[`${e.ammo_category}-damage-bonus`];
			const title = L.ammoCategory.names[e.ammo_category] ?? e.ammo_category;
			return {
				type: 'modifier',
				text: t ? fill(t, pct(e.modifier)) : `${title} damage: +${pct(e.modifier)}`,
				icon: icon('ammo-category', e.ammo_category)
			};
		}
		case 'gun-speed': {
			const t = modifierText[`${e.ammo_category}-shooting-speed-bonus`];
			const title = L.ammoCategory.names[e.ammo_category] ?? e.ammo_category;
			return {
				type: 'modifier',
				text: t ? fill(t, pct(e.modifier)) : `${title} shooting speed: +${pct(e.modifier)}`,
				icon: icon('ammo-category', e.ammo_category)
			};
		}
		case 'turret-attack': {
			const t = modifierText[`${e.turret_id}-attack-bonus`];
			const title = L.entity.names[e.turret_id] ?? e.turret_id;
			const item = placedBy[e.turret_id];
			return {
				type: 'modifier',
				text: t ? fill(t, pct(e.modifier)) : `${title} damage: +${pct(e.modifier)}`,
				icon: item ? icon('item', item) : icon('entity', e.turret_id)
			};
		}
		case 'change-recipe-productivity': {
			const r = recipes[e.recipe];
			const t = modifierText['change-recipe-productivity'] ?? '__1__ productivity: __2__';
			return {
				type: 'modifier',
				text: fill(t, r?.title ?? e.recipe, `+${pct(e.change)}`),
				icon: r ? icon('recipe', e.recipe) : undefined
			};
		}
		case 'unlock-space-location': {
			const t = modifierText['space-location-discovery'] ?? 'Discovers the location __1__.';
			return {
				type: 'modifier',
				text: fill(t, L.spaceLocation.names[e.space_location] ?? e.space_location),
				icon: icon('space-location', e.space_location)
			};
		}
		case 'unlock-quality': {
			const t = modifierText['unlock-quality'] ?? 'Unlocks the __1__ quality.';
			return {
				type: 'modifier',
				text: fill(t, L.quality.names[e.quality] ?? e.quality),
				icon: icon('quality', e.quality)
			};
		}
		default: {
			const t = modifierText[e.type];
			let value = '';
			if (typeof e.modifier === 'number') {
				value = ABSOLUTE_MODIFIERS.has(e.type) ? String(e.modifier) : pct(e.modifier);
			}
			if (t) return { type: 'modifier', text: fill(t, value) };
			const human = e.type.replace(/-/g, ' ');
			return { type: 'modifier', text: value ? `${human}: +${value}` : human };
		}
	}
}

function techTitle(name: string, p: Proto): string {
	let title = L.technology.names[name] ?? name;
	const level = name.match(/-(\d+)$/)?.[1];
	if (level && (p.upgrade || p.max_level) && !title.endsWith(` ${level}`)) title += ` ${level}`;
	return title;
}

/** Evaluates a technology count formula ("2^(L-7)*1000") for level L. */
function evalFormula(formula: string, level: number): number | undefined {
	const expr = formula.replace(/L/g, `(${level})`).replace(/\^/g, '**');
	if (!/^[\d.+\-*/()\s]+$/.test(expr)) return undefined;
	const v = Function(`"use strict"; return (${expr});`)() as unknown;
	return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined;
}

function techCost(unit: Proto | undefined, level: number): TechCost | undefined {
	if (!unit) return undefined;
	const ingredients: [string, number][] = arr(unit.ingredients).map((i: any) =>
		Array.isArray(i) ? [i[0], i[1]] : [i.name, i.amount]
	);
	for (const [n] of ingredients) icon('item', n);
	const formula: string | undefined = unit.count_formula;
	const count: number | undefined =
		unit.count ?? (formula ? evalFormula(formula, level) : undefined);
	if (formula && count === undefined) console.warn(`cannot evaluate count formula: ${formula}`);
	return {
		count,
		formula,
		level: formula ? level : undefined,
		time: unit.time,
		ingredients
	};
}

function entityRef(name: string): TechTrigger['ref'] {
	const item = placedBy[name];
	return item
		? { kind: 'item', name: item, icon: icon('item', item) }
		: { kind: 'entity', name, icon: icon('entity', name) };
}

function techTrigger(t: Proto | undefined): TechTrigger | undefined {
	if (!t) return undefined;
	switch (t.type) {
		case 'craft-item': {
			const name = typeof t.item === 'string' ? t.item : t.item?.name;
			const count = t.count ?? 1;
			return {
				type: t.type,
				text: `Craft ${count > 1 ? `${count} × ` : ''}${items[name]?.title ?? name}`,
				ref: { kind: 'item', name, icon: icon('item', name) },
				count
			};
		}
		case 'craft-fluid': {
			const name = t.fluid;
			return {
				type: t.type,
				text: `Produce ${t.amount ?? ''} ${fluids[name]?.title ?? name}`.replace('  ', ' '),
				ref: { kind: 'fluid', name, icon: icon('fluid', name) },
				count: t.amount
			};
		}
		case 'mine-entity': {
			// 2.1: `entities` (any of); older data: `entity`.
			const ents: string[] = arr<string>(t.entities).length ? arr<string>(t.entities) : [t.entity];
			const titles = [...new Set(ents.map((e) => L.entity.names[e] ?? e))];
			const list =
				titles.length > 1 ? `${titles.slice(0, -1).join(', ')} or ${titles.at(-1)}` : titles[0];
			return { type: t.type, text: `Mine ${list}`, ref: entityRef(ents[0]) };
		}
		case 'build-entity': {
			const name = typeof t.entity === 'string' ? t.entity : t.entity?.name;
			return { type: t.type, text: `Build ${L.entity.names[name] ?? name}`, ref: entityRef(name) };
		}
		case 'send-item-to-orbit': {
			const name = typeof t.item === 'string' ? t.item : t.item?.name;
			return {
				type: t.type,
				text: `Launch ${items[name]?.title ?? name} into orbit`,
				ref: { kind: 'item', name, icon: icon('item', name) }
			};
		}
		case 'create-space-platform':
			return { type: t.type, text: 'Create a space platform' };
		case 'capture-spawner':
			return { type: t.type, text: 'Capture a biter spawner' };
		case 'scripted':
			return { type: t.type, text: plain(t.trigger_description) ?? 'Scripted trigger' };
		default:
			return { type: t.type, text: t.type.replace(/-/g, ' ') };
	}
}

const techs: Record<string, Tech> = {};
for (const [name, p] of Object.entries(raw.technology)) {
	if (p.hidden) continue;
	techs[name] = {
		name,
		title: techTitle(name, p),
		description: plain(L.technology.descriptions?.[name]),
		prerequisites: arr<string>(p.prerequisites),
		successors: [],
		cost: techCost(p.unit, Number(name.match(/-(\d+)$/)?.[1] ?? 1)),
		trigger: techTrigger(p.research_trigger),
		effects: arr(p.effects).map(effectOf),
		maxLevel: p.max_level,
		upgrade: Boolean(p.upgrade),
		essential: Boolean(p.essential),
		order: p.order ?? ''
	};
	icon('technology', name);
}
for (const t of Object.values(techs)) {
	t.prerequisites = t.prerequisites.filter((p) => techs[p]);
	for (const p of t.prerequisites) techs[p].successors.push(t.name);
	for (const e of t.effects) {
		if (e.type !== 'unlock-recipe') continue;
		const r = recipes[e.recipe];
		if (!r) continue;
		r.unlockedBy.push(t.name);
		for (const a of r.products) {
			const it = lookup(a.kind, a.name);
			if (it && !it.unlockedBy.includes(t.name)) it.unlockedBy.push(t.name);
		}
	}
	for (const [pack] of t.cost?.ingredients ?? []) {
		if (items[pack]) items[pack].researchUses = (items[pack].researchUses ?? 0) + 1;
	}
}

// ---------------------------------------------------------------- groups

function cmpOrder(a: { order: string; name: string }, b: { order: string; name: string }): number {
	if (a.order !== b.order) return a.order < b.order ? -1 : 1;
	return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

type Sortable = GroupEntry & { order: string; subgroup: string; group: string };
const entries: Sortable[] = [
	...Object.values(items).map((i) => ({
		kind: 'item' as const,
		name: i.name,
		order: i.order,
		subgroup: i.subgroup,
		group: i.group
	})),
	...Object.values(fluids).map((i) => ({
		kind: 'fluid' as const,
		name: i.name,
		order: i.order,
		subgroup: i.subgroup,
		group: i.group
	})),
	// Recipes that are not simply "the recipe of item X" get their own grid slot (oil processing, barrels, ...).
	...Object.values(recipes)
		.filter((r) => !r.recycling && !items[r.name] && !fluids[r.name])
		.map((r) => ({
			kind: 'recipe' as const,
			name: r.name,
			order: r.order,
			subgroup: r.subgroup,
			group: r.group
		}))
];

const groups: Group[] = Object.values(itemGroups)
	.sort((a, b) =>
		cmpOrder({ order: a.order ?? '', name: a.name }, { order: b.order ?? '', name: b.name })
	)
	.map((g) => {
		const subs = Object.values(subgroups)
			.filter((s) => s.group === g.name)
			.sort((a, b) =>
				cmpOrder({ order: a.order ?? '', name: a.name }, { order: b.order ?? '', name: b.name })
			)
			.map((s) => ({
				name: s.name as string,
				entries: entries
					.filter((e) => e.subgroup === s.name)
					.sort(cmpOrder)
					.map(({ kind, name }) => ({ kind, name }))
			}))
			.filter((s) => s.entries.length > 0);
		return { name: g.name as string, title: L.itemGroup.names[g.name] ?? g.name, subgroups: subs };
	})
	.filter((g) => g.subgroups.length > 0);
for (const g of groups) icon('item-group', g.name);

const orphans = entries.filter(
	(e) =>
		!groups.some((g) =>
			g.subgroups.some((s) => s.entries.some((x) => x.kind === e.kind && x.name === e.name))
		)
);
if (orphans.length)
	console.warn('entries without a group:', orphans.map((o) => `${o.kind}/${o.name}`).join(', '));

// ---------------------------------------------------------------- search

const search: SearchEntry[] = [
	...Object.values(items).map((i) => ({ kind: 'item' as const, name: i.name, title: i.title })),
	...Object.values(fluids).map((i) => ({ kind: 'fluid' as const, name: i.name, title: i.title })),
	...entries
		.filter((e) => e.kind === 'recipe')
		.map((e) => ({ kind: 'recipe' as const, name: e.name, title: recipes[e.name].title })),
	...Object.values(techs).map((t) => ({ kind: 'tech' as const, name: t.name, title: t.title }))
].map((e) => ({ ...e, key: e.title.toLowerCase() }));

// ---------------------------------------------------------------- tech tree layout

const NODE_W = 124;
const NODE_H = 156;

async function layoutTechTree(): Promise<TechTreeLayout> {
	const elk = new ELK();
	const ordered = Object.values(techs).sort((a, b) => cmpOrder(a, b));
	const graph = await elk.layout({
		id: 'root',
		layoutOptions: {
			'elk.algorithm': 'layered',
			'elk.direction': 'DOWN',
			'elk.edgeRouting': 'ORTHOGONAL',
			'elk.layered.mergeEdges': 'true',
			'elk.spacing.nodeNode': '28',
			'elk.layered.spacing.nodeNodeBetweenLayers': '56',
			'elk.spacing.edgeEdge': '6',
			'elk.layered.spacing.edgeNodeBetweenLayers': '20',
			'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
			'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
			'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP'
		},
		children: ordered.map((t) => ({ id: t.name, width: NODE_W, height: NODE_H })),
		edges: ordered.flatMap((t) =>
			t.prerequisites.map((p) => ({ id: `${p}>${t.name}`, sources: [p], targets: [t.name] }))
		)
	});

	const nodes: TechTreeLayout['nodes'] = {};
	for (const c of graph.children ?? [])
		nodes[c.id] = { x: Math.round(c.x ?? 0), y: Math.round(c.y ?? 0) };
	const edges: TechTreeLayout['edges'] = (graph.edges ?? []).map((e) => {
		const [from, to] = e.id.split('>');
		const points: [number, number][] = [];
		for (const s of e.sections ?? []) {
			points.push([s.startPoint.x, s.startPoint.y]);
			for (const b of s.bendPoints ?? []) points.push([b.x, b.y]);
			points.push([s.endPoint.x, s.endPoint.y]);
		}
		return {
			from,
			to,
			points: points.map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number])
		};
	});
	return {
		width: Math.ceil(graph.width ?? 0),
		height: Math.ceil(graph.height ?? 0),
		nodeWidth: NODE_W,
		nodeHeight: NODE_H,
		nodes,
		edges
	};
}

// ---------------------------------------------------------------- icon conversion

async function convertIcons() {
	const byDir = new Map<string, string[]>();
	for (const key of usedIcons) {
		const [dir, name] = key.split('/');
		if (!byDir.has(dir)) byDir.set(dir, []);
		byDir.get(dir)!.push(name);
	}
	let converted = 0;
	const missing: string[] = [];
	for (const [dir, names] of byDir) {
		const out = join(ICONS, dir);
		mkdirSync(out, { recursive: true });
		const wanted = new Set(names);
		for (const f of readdirSync(out)) {
			if (!wanted.has(f.replace(/\.webp$/, ''))) rmSync(join(out, f));
		}
		const todo: string[] = [];
		for (const n of names) {
			const src = join(DUMP, dir, `${n}.png`);
			if (!existsSync(src)) {
				missing.push(`${dir}/${n}`);
				continue;
			}
			const dst = join(out, `${n}.webp`);
			if (existsSync(dst) && statSync(dst).mtimeMs >= statSync(src).mtimeMs) continue;
			todo.push(src);
		}
		const opts =
			dir === 'technology'
				? ['-resize', '128x128>', '-quality', '90']
				: ['-resize', '64x64>', '-define', 'webp:lossless=true'];
		for (let i = 0; i < todo.length; i += 200) {
			const batch = todo.slice(i, i + 200);
			await $`mogrify -path ${out} -format webp ${opts} ${batch}`.quiet();
			converted += batch.length;
		}
	}
	for (const d of existsSync(ICONS) ? readdirSync(ICONS) : []) {
		if (!byDir.has(d)) rmSync(join(ICONS, d), { recursive: true });
	}
	if (missing.length) console.warn(`missing icons (${missing.length}):`, missing.join(', '));
	console.log(`icons: ${usedIcons.size} used, ${converted} converted`);
}

// ---------------------------------------------------------------- write

const pedia: Pedia = {
	version: info.version,
	qualities,
	rocketLiftWeight: ROCKET_LIFT_WEIGHT,
	items,
	fluids,
	recipes,
	techs,
	crafters,
	surfaces,
	groups,
	search
};

mkdirSync(GEN, { recursive: true });
writeFileSync(join(GEN, 'pedia.json'), JSON.stringify(pedia));
const tree = await layoutTechTree();
writeFileSync(join(GEN, 'techtree.json'), JSON.stringify(tree));
await convertIcons();

console.log(
	[
		`Factorio ${info.version}`,
		`items ${Object.keys(items).length}`,
		`fluids ${Object.keys(fluids).length}`,
		`recipes ${Object.values(recipes).filter((r) => !r.recycling).length} (+${Object.values(recipes).filter((r) => r.recycling).length} recycling)`,
		`techs ${Object.keys(techs).length}`,
		`groups ${groups.map((g) => g.name).join('/')}`,
		`tree ${tree.width}x${tree.height}`
	].join(' | ')
);
console.log(`skipped (${skipped.length}):`, skipped.join(', '));
// elkjs' bundled fake worker keeps a handle open under Bun, and its terminateWorker()
// throws there, so exit explicitly.
process.exit(0);
