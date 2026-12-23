/**
 * Rate calculator for generators that need a partner (see PowerPlant). Shared by the app
 * and scripts/build-data.ts, which checks blockMultiplier against reactors built in game.
 */
import type { PowerPlant, PowerSource } from './types';

/**
 * Output of a 2 × N block of sources relative to one source alone. Each adjacent pair (N
 * across the two columns, 2 (N − 1) along them) gives both of its sources the neighbour
 * bonus. A lone source (1) is the exception and is not a block.
 */
export function blockMultiplier(rows: number, bonus: number): number {
	return 2 * rows + 2 * bonus * (3 * rows - 2);
}

export interface PlantResult {
	/** Energy the sources pass on (steam, heat or plasma), with neighbour bonus, W. */
	energy: number;
	/** Heat exchangers needed between the sources and the generators. */
	converters?: number;
	/** Generators needed to use all of `energy`. */
	generators: number;
	/** Electricity the generators make, W. */
	power: number;
	/** Fuel the sources burn, W; unaffected by the neighbour bonus. */
	fuel: number;
	/** Fuel items per minute, when the sources take a single fuel. */
	fuelPerMinute?: number;
	/** Electricity the sources draw, W. */
	electricity?: number;
}

/**
 * Rates of `count` sources of quality index `q` whose combined output is `multiplier`
 * times one source alone, with every other machine of the same quality.
 */
export function computePlant(
	plant: PowerPlant,
	source: PowerSource,
	q: number,
	count: number,
	multiplier: number
): PlantResult {
	const energy = multiplier * source.output[q];
	const fuel = count * source.fuel[q];
	return {
		energy,
		converters: plant.converter ? energy / plant.converter.power[q] : undefined,
		generators: energy / plant.power[q],
		power: energy,
		fuel,
		fuelPerMinute: source.fuelItem ? (fuel * 60) / source.fuelItem.value : undefined,
		electricity: source.electricity ? count * source.electricity[q] : undefined
	};
}
