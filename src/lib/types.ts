/** Data model produced by scripts/build-data.ts and consumed by the app. */

export type ItemKind = 'item' | 'fluid';

/** A recipe ingredient or product. */
export interface Amount {
	kind: ItemKind;
	name: string;
	amount: number;
	/** Expected extra amount on top of `amount` (2.1 `extra_count_fraction`). */
	extra?: number;
	/** Chance (0..1) the product is produced at all. */
	probability?: number;
	temperature?: number;
	minTemperature?: number;
	maxTemperature?: number;
}

export interface SurfaceCondition {
	property: string;
	title: string;
	unit: string;
	min?: number;
	max?: number;
}

export interface Recipe {
	name: string;
	title: string;
	description?: string;
	/** Crafting time in seconds (before machine speed). */
	time: number;
	categories: string[];
	ingredients: Amount[];
	products: Amount[];
	group: string;
	subgroup: string;
	order: string;
	/** Available from the start of the game. */
	enabled: boolean;
	/** Technologies that unlock this recipe. */
	unlockedBy: string[];
	/** Crafter ids (keys of Pedia.crafters). */
	madeIn: string[];
	allowProductivity: boolean;
	surfaceConditions?: SurfaceCondition[];
	/** Surfaces (planet names and "space-platform") where the surface conditions are met. */
	allowedOn?: string[];
	/** Hidden recycling recipe, shown only on the recycled item's page. */
	recycling?: boolean;
}

export interface Crafter {
	name: string;
	title: string;
	/** Icon path relative to static/, e.g. icons/item/assembling-machine-1.webp */
	icon: string;
	speed: number;
	/** Item that places this crafter, if any (link target). */
	item?: string;
}

export interface Source {
	kind: 'mining' | 'harvest' | 'pump' | 'asteroid';
	entity: string;
	title: string;
	icon: string;
	amount?: number;
	/** Mining time in seconds. */
	time?: number;
	requiredFluid?: { name: string; amount: number };
}

export interface Item {
	kind: ItemKind;
	name: string;
	/** Prototype type (item, ammo, module, fluid, ...). */
	type: string;
	title: string;
	description?: string;
	group: string;
	subgroup: string;
	order: string;
	stackSize?: number;
	/** Weight in grams as the game uses it: set in the prototype, or derived by the game from the recipe. */
	weight?: number;
	/** Items per rocket launch: floor(rocket lift weight / weight); 0 when too heavy to launch. */
	rocketCapacity?: number;
	/** Stats of the item, the entity it places or the equipment it becomes, per quality. */
	stats?: QualityStat[];
	/** Resistances of the entity it places, or of the armor itself. */
	resistances?: Resistance[];
	fuelValue?: string;
	/** Fuel category names as the game shows them ("Burnable fuel"). */
	fuelCategories?: string[];
	spoilTicks?: number;
	spoilResult?: string;
	burntResult?: string;
	plantResult?: string;
	/** Recipes that produce this item / fluid (non-hidden). */
	producedBy: string[];
	/** Recipes that consume this item / fluid (non-hidden). */
	consumedBy: string[];
	/** Hidden recycling recipe that takes this item as input. */
	recycledBy?: string;
	/** Technologies that unlock a recipe producing this item. */
	unlockedBy: string[];
	/** Technologies whose research cost uses this item (science packs). */
	researchUses?: number;
	sources: Source[];
	/** When this item places a crafting machine. */
	crafter?: { speed: number; categories: string[] };
	/** Fluids only. */
	defaultTemperature?: number;
	maxTemperature?: number;
	/** Worked numbers kept on the page like a note (steam). */
	notes?: Note;
}

export interface Note {
	text: string[];
	stats: QualityStat[];
}

export type Effect =
	{ type: 'unlock-recipe'; recipe: string } | { type: 'modifier'; text: string; icon?: string };

export interface TechCost {
	count?: number;
	/** Count formula for infinite technologies, e.g. "1000*(L - 2)". */
	formula?: string;
	/** Level the formula was evaluated at to give `count`. */
	level?: number;
	/** Seconds per unit. */
	time: number;
	ingredients: [name: string, amount: number][];
}

export interface TechTrigger {
	type: string;
	text: string;
	ref?: { kind: ItemKind | 'entity'; name: string; icon: string };
	count?: number;
}

export interface Tech {
	name: string;
	title: string;
	description?: string;
	prerequisites: string[];
	successors: string[];
	cost?: TechCost;
	trigger?: TechTrigger;
	effects: Effect[];
	maxLevel?: number | 'infinite';
	upgrade: boolean;
	essential: boolean;
	order: string;
}

export interface GroupEntry {
	kind: 'item' | 'fluid' | 'recipe';
	name: string;
}

export interface Group {
	name: string;
	title: string;
	subgroups: { name: string; entries: GroupEntry[] }[];
}

export interface SearchEntry {
	kind: 'item' | 'fluid' | 'recipe' | 'tech';
	name: string;
	title: string;
	/** Lower-cased title for matching. */
	key: string;
}

export type StatFormat =
	| 'number'
	| 'percent'
	| 'signedPercent'
	| 'power'
	| 'energy'
	| 'area'
	| 'perSecond'
	| 'perMinute'
	| 'celsius'
	| 'degPerSecond'
	| 'chunks'
	| 'kmh'
	| 'seconds'
	| 'machines'
	| 'text';

export interface Resistance {
	/** Damage type. */
	type: string;
	title: string;
	/** Flat reduction per hit. */
	decrease: number;
	/** Fraction of the rest that is absorbed (0..1). */
	percent: number;
}

/** One stat with a value per quality, in the order of Pedia.qualities. */
export interface QualityStat {
	key: string;
	label: string;
	format: StatFormat;
	/** Raw values (W, J, tiles, seconds, fractions for percentages); text for grid sizes. */
	values: (number | string)[];
}

export interface Quality {
	name: string;
	title: string;
	level: number;
	/** CSS colour of the quality in the game. */
	color: string;
}

/** One kind of source a generator can run on. Values are per quality, W. */
export interface PowerSource {
	/** Item that places the source. */
	item: string;
	/** Energy one source passes on (steam, heat or plasma) without neighbour bonus. */
	output: number[];
	/** Bonus each adjacent source adds (1 = +100%); 0 when sources do not boost each other. */
	neighbourBonus: number;
	/** Fuel one source burns at full output, whatever its neighbour bonus. */
	fuel: number[];
	/** The only fuel the source takes, for a count per minute. */
	fuelItem?: { name: string; value: number };
	/** Electricity one source draws. */
	electricity?: number[];
}

/** A generator that needs a partner to run, with what can feed it. */
export interface PowerPlant {
	/** Item of the generator, whose page shows the rate calculator. */
	generator: string;
	/** Electricity one generator makes at full load, W per quality. */
	power: number[];
	/** Machine between the sources and the generators (heat exchanger), with the heat it takes. */
	converter?: { item: string; power: number[] };
	sources: PowerSource[];
}

export interface Pedia {
	version: string;
	/** Visible qualities, normal first. */
	qualities: Quality[];
	/** Rocket lift limit in grams. */
	rocketLiftWeight: number;
	items: Record<string, Item>;
	fluids: Record<string, Item>;
	recipes: Record<string, Recipe>;
	techs: Record<string, Tech>;
	crafters: Record<string, Crafter>;
	surfaces: Record<string, { title: string; icon: string }>;
	groups: Group[];
	search: SearchEntry[];
	/** Rate calculators, by generator item. */
	power: Record<string, PowerPlant>;
}

export interface TechTreeLayout {
	width: number;
	height: number;
	nodeWidth: number;
	nodeHeight: number;
	nodes: Record<string, { x: number; y: number }>;
	edges: { from: string; to: string; points: [number, number][] }[];
}
