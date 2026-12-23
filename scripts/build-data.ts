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
	PowerPlant,
	PowerSource,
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
import { blockMultiplier } from '../src/lib/power';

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
type ExportedStat = { key: string; values: (number | string)[] };
type ExportedQuality = {
	name: string;
	level: number;
	default_multiplier: number;
	range_multiplier: number;
	asteroid_collector_collection_radius_bonus: number;
	logistic_cell_charging_energy_multiplier: number;
	logistic_cell_charging_station_count_bonus: number;
};
const exported = JSON.parse(readFileSync(EXPORT_FILE, 'utf8')) as {
	item_weights: Record<string, number>;
	qualities?: ExportedQuality[];
	stats?: Record<string, ExportedStat[]>;
	combat_robots?: Record<string, ExportedStat[]>;
	errors?: string[] | Record<string, never>;
};
if (!exported.qualities?.[0]?.default_multiplier || !exported.stats || !exported.combat_robots) {
	throw new Error(`${EXPORT_FILE} is from an older export mod: run \`bun run dump\` again`);
}
/** Values the export mod reads a few ticks into the map (personal roboports). */
const EXPORT_TICK_FILE = join(DUMP, 'factoriopedia-export-tick.json');
if (!existsSync(EXPORT_TICK_FILE)) {
	throw new Error(`${EXPORT_TICK_FILE} is missing: run \`bun run dump\` again`);
}
/** Reactors with a neighbour bonus, built alone and in 2 × N blocks and run (one value per reactor). */
type ReactorProbe = {
	neighbour_bonus: number;
	layouts: {
		columns: number;
		rows: number;
		/** Bonus each reactor gets; reactors only (the API hides it on fusion reactors). */
		bonus?: number[];
		/** Fuel each reactor burns, W. */
		fuel_power: number[];
		/** Temperature of the fluid each reactor makes, mixed along its pipe connections. */
		temperature?: number[];
	}[];
};
const exportedTick = JSON.parse(readFileSync(EXPORT_TICK_FILE, 'utf8')) as {
	roboports: Record<string, { construction_area: number[]; robot_limit: number[] }>;
	reactors?: Record<string, ReactorProbe>;
	/**
	 * Thrusters flown full from rest, per quality: the engine's thrust (per tick, the value
	 * the platform acceleration expression takes) and the fuel burnt per second.
	 */
	thrusters?: Record<string, { thrust: number[]; fluid_usage: number[] }>;
	errors?: string[] | Record<string, never>;
};
if (!exportedTick.reactors || !exportedTick.thrusters) {
	throw new Error(`${EXPORT_TICK_FILE} is from an older export mod: run \`bun run dump\` again`);
}
for (const [file, errors] of [
	['export', exported.errors],
	['export (tick)', exportedTick.errors]
] as const) {
	if (Array.isArray(errors) && errors.length)
		console.warn(`${file} mod errors:`, errors.join('; '));
}
const QUALITIES = exported.qualities;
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

/** The game's tooltip labels (core.cfg [description]). */
const DESC = loadCfgSection('description');
function desc(key: string): string {
	const label = DESC[key];
	if (!label) throw new Error(`no [description] ${key} in the game locale`);
	return label;
}
const damageTypes = loadLocale('damage-type').names;
const fuelCategoryTitles = loadLocale('fuel-category').names;
const pollutants = loadLocale('airborne-pollutant').names;

/**
 * Stats exported by scripts/export-mod, plus the ones build-data adds from data.raw.
 * Labels follow the game's tooltip strings (core.cfg [description]) where it has one.
 */
const STAT_DEFS: Record<string, { label: string; format: StatFormat }> = {
	dimensions: { label: desc('dimensions'), format: 'text' },
	mining_time: { label: desc('mining-time'), format: 'seconds' },
	drain: { label: desc('min-energy-consumption'), format: 'power' },
	heat_output: { label: desc('heat-output'), format: 'power' },
	neighbour_bonus: { label: desc('neighbour-bonus'), format: 'percent' },
	efficiency: { label: desc('effectivity'), format: 'percent' },
	max_temperature: { label: desc('maximum-temperature'), format: 'celsius' },
	target_temperature: { label: desc('target-temperature'), format: 'celsius' },
	base_productivity: { label: desc('base-productivity'), format: 'signedPercent' },
	automatic_range: { label: desc('automatic-range'), format: 'number' },
	manual_range: { label: desc('manual-range'), format: 'number' },
	min_range: { label: desc('min-range'), format: 'number' },
	energy_per_shot: { label: desc('energy-per-shot'), format: 'energy' },
	robot_speed: { label: desc('speed'), format: 'kmh' },
	walking_speed: { label: desc('walking-speed'), format: 'percent' },
	magazine_size: { label: desc('magazine-size'), format: 'number' },
	range_modifier: { label: desc('range-modifier'), format: 'percent' },
	energy_per_hitpoint: { label: desc('energy-to-recharge-one-shield'), format: 'energy' },
	recharge_speed: { label: desc('recharge-speed'), format: 'perSecond' },
	buffer_recharge_rate: { label: desc('buffer-recharge-rate'), format: 'power' },
	construction_area: { label: desc('construction-area'), format: 'area' },
	robot_limit: { label: desc('personal-roboport-max-robot-count'), format: 'number' },
	charging_stations: { label: desc('robot-charging-stations'), format: 'number' },
	robot_recharge_rate: { label: desc('robot-recharge-rate'), format: 'power' },
	robot_lifetime: { label: desc('robot-lifetime'), format: 'seconds' },
	collection_area: { label: desc('collection-area'), format: 'area' },
	damage: { label: desc('damage'), format: 'text' },
	area_of_effect_size: { label: desc('area-of-effect-size'), format: 'number' },
	// The game nests this under the area of effect size; no label of its own.
	area_damage: { label: 'Area damage', format: 'text' },
	piercing_power: { label: desc('piercing-power'), format: 'number' },
	heal: { label: desc('heal'), format: 'number' },
	max_jumps: { label: desc('max-jumps'), format: 'number' },
	creates: { label: desc('creates-number-entities-key'), format: 'text' },
	thrust: { label: desc('thrust'), format: 'text' },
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

/** Definition of an exported key; "pollution:<pollutant>" and "fluid_*:<fluid>" carry a name. */
function statDef(key: string): { label: string; format: StatFormat } {
	const [base, arg] = key.split(':');
	if (arg !== undefined) {
		const fluid = L.fluid.names[arg] ?? arg;
		if (base === 'pollution') return { label: pollutants[arg] ?? arg, format: 'perMinute' };
		if (base === 'fluid_consumption')
			return { label: `${desc('fluid-consumption')} (${fluid})`, format: 'perSecond' };
		if (base === 'fluid_output')
			return { label: `${desc('fluid-output')} (${fluid})`, format: 'perSecond' };
	}
	const def = STAT_DEFS[key];
	if (!def) throw new Error(`unknown stat "${key}" from the export mod: add it to STAT_DEFS`);
	return def;
}

function toStats(list: ExportedStat[] | undefined): QualityStat[] {
	return (list ?? []).map(({ key, values }) => ({
		key,
		...statDef(key),
		values: values.map(tidy)
	}));
}

function statsOf(item: string): QualityStat[] | undefined {
	const list = toStats(exported.stats![item]);
	return list.length ? list : undefined;
}

function cssColor(c: unknown): string {
	const [r, g, b] = Array.isArray(c) ? c : [(c as Proto).r, (c as Proto).g, (c as Proto).b];
	const scale = Math.max(r, g, b) > 1 ? 1 : 255;
	return `rgb(${Math.round(r * scale)} ${Math.round(g * scale)} ${Math.round(b * scale)})`;
}

const qualities: Quality[] = QUALITIES.map(({ name, level }) => {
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
			fuelCategories: (arr<string>(p.fuel_categories).length
				? arr<string>(p.fuel_categories)
				: p.fuel_category
					? [p.fuel_category as string]
					: undefined
			)?.map((c) => fuelCategoryTitles[c] ?? c),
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

// ---------------------------------------------------------------- stats from data.raw

/** A single value or a list; Lua empty tables come out as {}, which hold nothing. */
function list(v: unknown): Proto[] {
	if (v == null) return [];
	return (Array.isArray(v) ? v : [v]).filter(
		(x) => x && typeof x === 'object' && Object.keys(x).length
	);
}

const SI: Record<string, number> = { '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
/** "1000kW" -> 1e6 (W or J). */
function parseEnergy(s: string | undefined): number | undefined {
	const m = s?.match(/^([\d.]+)\s*([kKMGT]?)[WJ]$/);
	return m ? Number(m[1]) * SI[m[2]] : undefined;
}

const fmtPlain = (v: number) =>
	(+v.toPrecision(6)).toLocaleString('en-US', { maximumFractionDigits: 3 });

/** Entity and equipment prototypes by name (item, recipe and other prototypes share names). */
const NOT_ENTITY = new Set([
	...ITEM_TYPES,
	'recipe',
	'technology',
	'fluid',
	'tile',
	'item-group',
	'item-subgroup'
]);
const entityProtos: Record<string, Proto> = {};
const equipmentProtos: Record<string, Proto> = {};
for (const [type, protos] of Object.entries(raw)) {
	if (NOT_ENTITY.has(type)) continue;
	for (const [name, p] of Object.entries(protos)) {
		if (!p || typeof p !== 'object') continue;
		if (type.endsWith('-equipment')) equipmentProtos[name] = p;
		else if (p.collision_box || p.selection_box || p.max_health) entityProtos[name] ??= p;
	}
}

interface Hit {
	amount: number;
	type: string;
	/** Applied to everything in an area rather than to the target. */
	area: boolean;
	/** Copies per use, e.g. 12 shotgun pellets. */
	count: number;
}
interface Attack {
	hits: Hit[];
	heal: number;
	piercing: number;
	areaSize: number;
	maxJumps: number;
	creates: { entity: string; count: number }[];
}

const MAX_TRIGGER_DEPTH = 12;

/** Where in the trigger tree a walk is. */
interface WalkContext {
	area: boolean;
	count: number;
	/** Damage multiplier: the attack's damage_modifier. */
	scale: number;
	depth: number;
}

/**
 * Collects what an attack does by following its trigger tree the way the game's
 * tooltip does: through projectiles, streams, beams, chains, smoke clouds and the
 * combat robots it creates, skipping what the game hides (show_in_tooltip = false).
 */
function walkAction(action: unknown, out: Attack, ctx: WalkContext): void {
	if (ctx.depth > MAX_TRIGGER_DEPTH) return;
	for (const trigger of list(action)) {
		if (trigger.show_in_tooltip === false) continue;
		const next = { ...ctx, count: ctx.count * (trigger.repeat_count ?? 1), depth: ctx.depth + 1 };
		// An area hits what is in it; one that only spawns projectiles from the target
		// outwards (an atomic bomb's waves) still covers that area. Projectiles spawned
		// around the shooter (shotgun pellets) are just a spread.
		if (
			trigger.type === 'area' &&
			(trigger.target_entities !== false || trigger.trigger_from_target)
		) {
			next.area = true;
			out.areaSize = Math.max(out.areaSize, trigger.radius ?? 0);
		}
		if (trigger.type === 'cluster') next.count *= trigger.cluster_count ?? 1;
		for (const delivery of list(trigger.action_delivery)) walkDelivery(delivery, out, next);
	}
}

function walkDelivery(d: Proto, out: Attack, ctx: WalkContext): void {
	switch (d.type) {
		case 'instant':
			walkEffects(d.target_effects, out, ctx, true);
			walkEffects(d.source_effects, out, ctx, false);
			break;
		case 'projectile':
		case 'artillery': {
			const p = raw.projectile?.[d.projectile] ?? raw['artillery-projectile']?.[d.projectile];
			if (!p) break;
			out.piercing = Math.max(out.piercing, p.piercing_damage ?? 0);
			walkAction(p.action, out, ctx);
			walkAction(p.final_action, out, ctx);
			break;
		}
		case 'stream': {
			const stream = raw.stream?.[d.stream];
			if (stream) {
				walkAction(stream.initial_action, out, ctx);
				walkAction(stream.action, out, ctx);
			}
			break;
		}
		case 'beam':
			// One hit per shot (the beams have action_triggered_automatically = false).
			walkAction(raw.beam?.[d.beam]?.action, out, ctx);
			break;
		case 'chain': {
			// Each jump hits one more target for the same damage; only the jumps are new.
			const chain = raw['chain-active-trigger']?.[d.chain];
			if (chain) out.maxJumps = Math.max(out.maxJumps, chain.max_jumps ?? 0);
			break;
		}
		case 'delayed':
			walkAction(raw['delayed-active-trigger']?.[d.delayed_trigger]?.action, out, ctx);
			break;
	}
}

function walkEffects(v: unknown, out: Attack, ctx: WalkContext, onTarget: boolean): void {
	for (const e of list(v)) {
		if (e.show_in_tooltip === false) continue;
		switch (e.type) {
			case 'damage': {
				// Damage in source effects hits the shooter itself (a land mine's self-destruct).
				if (!onTarget) break;
				const amount: number = (e.damage?.amount ?? 0) * ctx.scale;
				if (amount < 0) out.heal += -amount;
				else if (amount > 0)
					out.hits.push({ amount, type: e.damage.type, area: ctx.area, count: ctx.count });
				break;
			}
			case 'nested-result':
				walkAction(e.action, out, ctx);
				break;
			case 'create-entity':
			case 'create-smoke': {
				const robot = raw['combat-robot']?.[e.entity_name] ?? raw['capture-robot']?.[e.entity_name];
				if (robot) {
					out.creates.push({
						entity: e.entity_name,
						count: ctx.count * Math.max(1, list(e.offsets).length)
					});
					const attack = robot.attack_parameters;
					walkAction(attack?.ammo_type?.action, out, {
						area: false,
						count: 1,
						scale: attack?.damage_modifier ?? 1,
						depth: ctx.depth
					});
				}
				const smoke = raw['smoke-with-trigger']?.[e.entity_name];
				if (smoke) walkAction(smoke.action, out, ctx);
				break;
			}
		}
	}
}

/** What one use of `attack` (attack parameters, or an ammo type alone) does. */
function attackOf(
	attack: Proto | undefined,
	ammoType: unknown = attack?.ammo_type
): Attack | undefined {
	// Ammo can list one ammo type per source (default, vehicle...): the default one.
	const types = list(ammoType);
	const ammo = types.find((t) => !t.source_type || t.source_type === 'default') ?? types[0];
	if (!ammo) return undefined;
	const out: Attack = { hits: [], heal: 0, piercing: 0, areaSize: 0, maxJumps: 0, creates: [] };
	walkAction(ammo.action, out, {
		area: false,
		count: 1,
		scale: attack?.damage_modifier ?? 1,
		depth: 0
	});
	return out.hits.length || out.heal || out.areaSize || out.creates.length ? out : undefined;
}

/** "1,000 Physical + 100 Explosion", "1,000 × 100 Explosion + 1,000 × 400 Explosion". */
function hitText(hits: Hit[], multiplier: number): string {
	return hits
		.map(
			(h) =>
				`${h.count > 1 ? `${fmtPlain(h.count)} × ` : ''}${fmtPlain(h.amount * multiplier)} ${damageTypes[h.type] ?? h.type}`
		)
		.join(' + ');
}

function row(key: string, values: (number | string)[]): QualityStat {
	return { key, ...statDef(key), values: values.map(tidy) };
}
const perQuality = (fn: (q: ExportedQuality) => number | string) => QUALITIES.map(fn);

/**
 * Rows for an attack. Ammo, capsules and land mines deal more damage at higher
 * quality (the quality's default multiplier, as the game shows); turrets and
 * equipment with built-in ammo do not.
 */
function attackStats(attack: Attack, scaled: boolean): QualityStat[] {
	const m = (q: ExportedQuality) => (scaled ? q.default_multiplier : 1);
	const out: QualityStat[] = [];
	const direct = attack.hits.filter((h) => !h.area);
	const inArea = attack.hits.filter((h) => h.area);
	if (direct.length)
		out.push(
			row(
				'damage',
				perQuality((q) => hitText(direct, m(q)))
			)
		);
	if (attack.areaSize)
		out.push(
			row(
				'area_of_effect_size',
				perQuality(() => attack.areaSize)
			)
		);
	if (inArea.length)
		out.push(
			row(
				'area_damage',
				perQuality((q) => hitText(inArea, m(q)))
			)
		);
	if (attack.piercing)
		out.push(
			row(
				'piercing_power',
				perQuality(() => attack.piercing)
			)
		);
	if (attack.heal)
		out.push(
			row(
				'heal',
				perQuality((q) => attack.heal * m(q))
			)
		);
	if (attack.maxJumps)
		out.push(
			row(
				'max_jumps',
				perQuality(() => attack.maxJumps)
			)
		);
	for (const c of attack.creates) {
		out.push(
			row(
				'creates',
				perQuality(() =>
					fill(
						desc('creates-number-entities-value'),
						fmtPlain(c.count),
						L.entity.names[c.entity] ?? c.entity
					)
				)
			)
		);
		out.push(...toStats(exported.combat_robots![c.entity]));
	}
	return out;
}

/** Stats the export mod cannot give, from data.raw and the quality prototypes. */
function extraStats(item: Item, p: Proto): QualityStat[] {
	const out: QualityStat[] = [];
	const entity = p.place_result ? entityProtos[p.place_result] : undefined;
	const equipment = p.place_as_equipment_result
		? equipmentProtos[p.place_as_equipment_result]
		: undefined;

	let attack: Attack | undefined;
	let scaled = true;
	if (item.type === 'ammo') attack = attackOf(undefined, p.ammo_type);
	else if (item.type === 'capsule') attack = attackOf(p.capsule_action?.attack_parameters);
	else if (entity?.type === 'land-mine') attack = attackOf(undefined, { action: entity.action });
	else if (entity?.type === 'electric-turret' || equipment?.type === 'active-defense-equipment') {
		attack = attackOf((entity ?? equipment)!.attack_parameters);
		scaled = false;
	}
	if (attack) out.push(...attackStats(attack, scaled));

	if (equipment?.type === 'roboport-equipment') {
		const probed = exportedTick.roboports[item.name];
		if (!probed) throw new Error(`no roboport probe for ${item.name} in ${EXPORT_TICK_FILE}`);
		out.push(row('construction_area', probed.construction_area));
		out.push(row('robot_limit', probed.robot_limit));
		const stations = equipment.charging_station_count ?? 0;
		const byQuality = Boolean(equipment.charging_station_count_affected_by_quality);
		out.push(
			row(
				'charging_stations',
				perQuality((q) => stations + (byQuality ? q.logistic_cell_charging_station_count_bonus : 0))
			)
		);
		const charging = parseEnergy(equipment.charging_energy);
		if (charging)
			out.push(
				row(
					'robot_recharge_rate',
					perQuality((q) => charging * q.logistic_cell_charging_energy_multiplier)
				)
			);
	}
	if (entity?.type === 'asteroid-collector' && entity.collection_radius) {
		out.push(
			row(
				'collection_area',
				perQuality(
					(q) => 2 * (entity.collection_radius + q.asteroid_collector_collection_radius_bonus)
				)
			)
		);
	}
	if (entity?.type === 'thruster') out.push(...thrusterStats(entity));
	if (entity?.type === 'lightning-attractor' && entity.efficiency) {
		out.push(
			row(
				'efficiency',
				perQuality(() => entity.efficiency)
			)
		);
	}
	return out;
}

/**
 * Thrust shown in the tooltip: the engine's per-tick thrust × 60 × 1000. No API gives the
 * tooltip value; this factor gives the wiki's 0.6–6.12 GN for a normal thruster.
 */
const THRUST_DISPLAY = 60 * 1000;

/** "0.6–6.12 G" style range, both ends in the unit prefix of the larger one. */
function siRange(min: number, max: number, unit: string): string {
	const prefixes = ['', 'k', 'M', 'G', 'T'];
	let i = 0;
	while (max / 1000 ** i >= 1000 && i < prefixes.length - 1) i++;
	const f = (v: number) => fmtPlain(+(v / 1000 ** i).toFixed(2));
	return `${f(min)}–${f(max)} ${prefixes[i]}${unit}`;
}

/**
 * A thruster's fuel use and thrust from its emptiest (fill level up to min_performance)
 * to fullest performance. Each unit of both fluids gives their fuel values at the point's
 * efficiency. The fuel use at full performance is measured per quality on a flying
 * platform (scripts/export-mod), which also checks that thrust follows this rule.
 */
function thrusterStats(entity: Proto): QualityStat[] {
	const probe = exportedTick.thrusters![entity.name];
	if (!probe) throw new Error(`no thruster probe for ${entity.name} in ${EXPORT_TICK_FILE}`);
	const { min_performance: low, max_performance: high } = entity;
	const fluids = [entity.fuel_fluid_box.filter, entity.oxidizer_fluid_box.filter] as string[];
	const energy = fluids.reduce((sum, f) => sum + parseEnergy(raw.fluid[f].fuel_value)!, 0);
	const maxUse = probe.fluid_usage.map(tidy) as number[];
	const minUse = maxUse.map((u) => (u * low.fluid_usage) / high.fluid_usage);
	maxUse.forEach((u, q) => {
		const want = (u / 60) * high.effectivity * energy;
		if (Math.abs(probe.thrust[q] - want) > 0.01 * want) {
			console.warn(
				`thruster probe ${entity.name} (quality ${q}): thrust ${probe.thrust[q]}, expected ${want}`
			);
		}
	});
	return [
		...fluids.map((f) =>
			row(
				`fluid_consumption:${f}`,
				maxUse.map((u, q) => `${fmtPlain(+minUse[q].toFixed(2))}–${fmtPlain(u)}/s`)
			)
		),
		row(
			'thrust',
			maxUse.map((u, q) =>
				siRange(
					(minUse[q] / 60) * low.effectivity * energy * THRUST_DISPLAY,
					(u / 60) * high.effectivity * energy * THRUST_DISPLAY,
					'N'
				)
			)
		)
	];
}

/** Resistances of the placed entity, or of the item itself (armor). */
function resistancesOf(p: Proto): Item['resistances'] {
	const source = p.place_result ? entityProtos[p.place_result] : p;
	const list_ = arr(source?.resistances)
		.filter((r) => r.decrease || r.percent)
		.map((r) => ({
			type: r.type as string,
			title: damageTypes[r.type] ?? r.type,
			decrease: r.decrease ?? 0,
			percent: (r.percent ?? 0) / 100
		}));
	return list_.length ? list_ : undefined;
}

/** The export mod derives pollution from emissions per joule; it must match the prototype's per minute. */
function checkPollution(item: Item, p: Proto): void {
	const entity = p.place_result ? entityProtos[p.place_result] : undefined;
	const expected =
		entity?.energy_source?.emissions_per_minute ?? entity?.burner?.emissions_per_minute;
	for (const s of item.stats ?? []) {
		if (!s.key.startsWith('pollution:')) continue;
		const want = expected?.[s.key.slice('pollution:'.length)];
		if (
			typeof want !== 'number' ||
			Math.abs((s.values[0] as number) - want) > 1e-3 * Math.abs(want)
		) {
			console.warn(`pollution of ${item.name}: export says ${s.values[0]}, data.raw says ${want}`);
		}
	}
}

for (const it of Object.values(items)) {
	const p = ITEM_TYPES.map((t) => raw[t]?.[it.name]).find(Boolean)!;
	const extra = extraStats(it, p);
	if (extra.length) it.stats = [...(it.stats ?? []), ...extra];
	it.resistances = resistancesOf(p);
	checkPollution(it, p);
}

// ---------------------------------------------------------------- power plants

/**
 * Generators that need a partner to run and what can feed them, for the rate calculator
 * on the generator's page. Heat reaches a steam turbine through heat exchangers.
 */
const POWER_PLANTS: { generator: string; converter?: string; sources: string[] }[] = [
	{ generator: 'steam-engine', sources: ['boiler'] },
	{
		generator: 'steam-turbine',
		converter: 'heat-exchanger',
		sources: ['nuclear-reactor', 'heating-tower']
	},
	{ generator: 'fusion-generator', sources: ['fusion-reactor'] }
];

/** Per-quality values of a stat from the export mod (tidied like the stats tables). */
function exportedValues(item: string, key: string): number[] {
	const values = exported.stats![item]?.find((s) => s.key === key)?.values;
	if (!values) throw new Error(`power plant: ${item} has no "${key}" stat in the export`);
	return values.map(tidy) as number[];
}

const scaled = (values: number[], k: number) => values.map((v) => v * k);

/** The only item a burner takes as fuel, if it takes exactly one. */
function onlyFuel(burner: Proto): PowerSource['fuelItem'] {
	const categories = new Set([
		...arr<string>(burner.fuel_categories),
		...(burner.fuel_category ? [burner.fuel_category as string] : [])
	]);
	const fuels = ITEM_TYPES.flatMap((t) => Object.values(raw[t] ?? {})).filter(
		(p) =>
			p.fuel_value &&
			[...arr<string>(p.fuel_categories), p.fuel_category].some((c) => categories.has(c))
	);
	const value = fuels.length === 1 ? parseEnergy(fuels[0].fuel_value) : undefined;
	return value ? { name: fuels[0].name, value } : undefined;
}

/** Name of the entity an item places. */
function placedEntity(item: string): string {
	const p = ITEM_TYPES.map((t) => raw[t]?.[item]).find(Boolean);
	if (!p?.place_result) throw new Error(`power plant: ${item} places no entity`);
	return p.place_result;
}

function powerSource(item: string): PowerSource {
	const entity = entityProtos[placedEntity(item)];
	const burner = entity.burner ?? entity.energy_source;
	const usage = exportedValues(item, 'energy_usage');
	const source: PowerSource = {
		item,
		output: [],
		neighbourBonus: exportedTick.reactors![entity.name]?.neighbour_bonus ?? 0,
		fuel: usage,
		fuelItem: onlyFuel(burner)
	};
	if (entity.type === 'fusion-reactor') {
		// A fusion generator makes amount × temperature × heat capacity from plasma; the
		// reactor burns as much fuel as that, and its energy usage is the electricity it draws.
		const fluid = raw.fluid[entity.output_fluid_box.filter];
		const perUnit = parseEnergy(fluid.heat_capacity)! * fluid.default_temperature;
		source.output = scaled(exportedValues(item, `fluid_output:${fluid.name}`), perUnit);
		source.fuel = source.output;
		source.electricity = usage;
	} else if (entity.type === 'reactor') {
		source.output = exportedValues(item, 'heat_output');
	} else {
		// Boiler: the steam carries what the fuel gives at the burner's effectivity.
		source.output = scaled(usage, burner.effectivity ?? 1);
	}
	return source;
}

const power: Record<string, PowerPlant> = {};
for (const { generator, converter, sources } of POWER_PLANTS) {
	power[generator] = {
		generator,
		power: exportedValues(generator, 'energy_production'),
		converter: converter
			? { item: converter, power: exportedValues(converter, 'energy_usage') }
			: undefined,
		sources: sources.map(powerSource)
	};
}

/**
 * The calculator assumes what the reactor probes measure in game: 2 × N blocks give
 * blockMultiplier(N) times one reactor, and fuel use does not change with the bonus.
 */
function checkReactorProbes(): void {
	const sources = new Map(Object.values(power).flatMap((p) => p.sources.map((s) => [s.item, s])));
	for (const [name, probe] of Object.entries(exportedTick.reactors!)) {
		const source = sources.get(name);
		const entity = entityProtos[name];
		const fluid = entity.output_fluid_box && raw.fluid[entity.output_fluid_box.filter];
		for (const { columns, rows, bonus, fuel_power, temperature } of probe.layouts) {
			const at = `${name} ${columns}×${rows}`;
			const want = columns === 1 && rows === 1 ? 1 : blockMultiplier(rows, probe.neighbour_bonus);
			const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
			// Fusion reactors show their bonus only as plasma temperature, which mixes with the
			// cooler plasma of the first ticks, so it gets a looser tolerance.
			const [got, tolerance] = bonus
				? [sum(bonus.map((b) => 1 + b)), 1e-9]
				: temperature && fluid
					? [sum(temperature) / fluid.default_temperature, 0.02]
					: [NaN, 0];
			if (!(Math.abs(got - want) <= tolerance * want)) {
				console.warn(
					`reactor probe ${at}: output ${got} × one reactor, calculator assumes ${want}`
				);
			}
			const fuel = source?.fuel[0];
			if (fuel !== undefined && fuel_power.some((f) => Math.abs(f - fuel) > 1e-3 * fuel)) {
				console.warn(
					`reactor probe ${at}: burns ${fuel_power.join(', ')} W, calculator assumes ${fuel}`
				);
			}
		}
	}
}
checkReactorProbes();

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

// ---------------------------------------------------------------- steam notes

/**
 * Worked numbers on the steam page, which has several sources: what a full fluid wagon
 * or storage tank of turbine steam is worth, and how many steam turbines one machine
 * making steam by recipe feeds. Every machine and container in a quality column is of
 * that quality; no modules or beacons.
 */
function steamNotes(): Item['notes'] {
	const steam = raw.fluid.steam;
	const turbine = entityProtos['steam-turbine'];
	const temperature: number = turbine.maximum_temperature;
	const heatCapacity = parseEnergy(steam.heat_capacity)!;
	// A steam turbine makes heat capacity × degrees above the default temperature per unit.
	const perUnit =
		heatCapacity * (temperature - steam.default_temperature) * (turbine.effectivity ?? 1);
	const usage = exportedValues('steam-turbine', 'fluid_consumption:steam');
	const turbines = `${items['steam-turbine'].title}s`;
	const stats: QualityStat[] = [];
	for (const container of ['fluid-wagon', 'storage-tank']) {
		const volume = exportedValues(container, 'fluid_capacity');
		const title = items[container].title;
		stats.push(
			{
				key: `${container}:energy`,
				label: `${title}: energy`,
				format: 'energy',
				values: volume.map((v) => tidy(v * perUnit))
			},
			{
				key: `${container}:turbine-time`,
				label: `${title}: turbine time`,
				format: 'seconds',
				values: volume.map((v, q) => tidy(v / usage[q]))
			}
		);
	}
	for (const recipe of Object.values(recipes)) {
		const product = recipe.products.find(
			(a) => a.kind === 'fluid' && a.name === 'steam' && a.temperature === temperature
		);
		if (!product || recipe.recycling) continue;
		for (const id of recipe.madeIn) {
			const crafter = crafters[id];
			if (!crafter.item) continue;
			const rate = exportedValues(crafter.item, 'crafting_speed').map(
				(speed) => (product.amount * speed) / recipe.time
			);
			stats.push(
				{
					key: `${recipe.name}:${id}:steam`,
					label: `${recipe.title}, ${crafter.title}: steam`,
					format: 'perSecond',
					values: rate.map(tidy)
				},
				{
					key: `${recipe.name}:${id}:turbines`,
					label: `${recipe.title}, ${crafter.title}: ${turbines}`,
					format: 'machines',
					values: rate.map((v, q) => tidy(v / usage[q]))
				}
			);
		}
	}
	return {
		text: [
			`In a ${items['steam-turbine'].title}, ${fmtPlain(temperature)} °C steam gives ${fmtPlain(perUnit / 1000)} kJ per unit: ${fmtPlain(heatCapacity / 1000)} kJ for each °C above ${fmtPlain(steam.default_temperature)} °C.`,
			`Energy is what a full container of ${fmtPlain(temperature)} °C steam makes in steam turbines; turbine time is how long it runs one turbine. ${turbines} per machine are those its steam keeps at full output.`,
			'Each column uses that quality for every machine and container, without modules or beacons.'
		],
		stats
	};
}
fluids.steam.notes = steamNotes();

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
	search,
	power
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
