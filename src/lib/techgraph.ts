import { pedia } from './data';

/** All technologies required (transitively) before `name`, excluding itself. */
export function ancestorsOf(name: string): Set<string> {
	const out = new Set<string>();
	const stack = [...(pedia.techs[name]?.prerequisites ?? [])];
	while (stack.length) {
		const t = stack.pop()!;
		if (out.has(t)) continue;
		out.add(t);
		stack.push(...(pedia.techs[t]?.prerequisites ?? []));
	}
	return out;
}

export interface ChainCost {
	/** Technologies in the chain, including the target. */
	techs: number;
	/** Science packs needed, by item name (techs with a fixed count only). */
	packs: [name: string, amount: number][];
	/** Research time in seconds at lab speed 1, summed over the chain. */
	time: number;
	/** Trigger technologies in the chain (no science cost). */
	triggers: number;
}

/** Total cost of researching `name` and everything it depends on. */
export function chainCost(name: string): ChainCost {
	const all = [...ancestorsOf(name), name];
	const packs = new Map<string, number>();
	let time = 0;
	let triggers = 0;
	for (const t of all) {
		const tech = pedia.techs[t];
		if (!tech) continue;
		if (!tech.cost) {
			triggers++;
			continue;
		}
		const count = tech.cost.count ?? 0;
		time += count * tech.cost.time;
		for (const [pack, amount] of tech.cost.ingredients) {
			packs.set(pack, (packs.get(pack) ?? 0) + count * amount);
		}
	}
	const order = (n: string) => pedia.items[n]?.order ?? n;
	return {
		techs: all.length,
		packs: [...packs].sort((a, b) => (order(a[0]) < order(b[0]) ? -1 : 1)),
		time,
		triggers
	};
}
