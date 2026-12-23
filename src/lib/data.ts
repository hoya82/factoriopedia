import { asset, resolve } from '$app/paths';
import type { AssetPath } from '$app/types';
import raw from './generated/pedia.json';
import type {
	Amount,
	GroupEntry,
	Item,
	ItemKind,
	Pedia,
	Recipe,
	SearchEntry,
	StatFormat,
	Tech
} from './types';

export const pedia = raw as unknown as Pedia;

export type RefKind = ItemKind | 'recipe' | 'tech';

export function getItem(kind: ItemKind, name: string): Item | undefined {
	return kind === 'fluid' ? pedia.fluids[name] : pedia.items[name];
}

export function getRecipe(name: string): Recipe | undefined {
	return pedia.recipes[name];
}

export function getTech(name: string): Tech | undefined {
	return pedia.techs[name];
}

const ICON_DIR: Record<RefKind, string> = {
	item: 'item',
	fluid: 'fluid',
	recipe: 'recipe',
	tech: 'technology'
};

/** URL of an icon path produced by the data build (e.g. "icons/item/iron-plate.webp"). */
export function iconUrl(path: string): string {
	return asset(path as AssetPath);
}

export function iconOf(kind: RefKind, name: string): string {
	return iconUrl(`icons/${ICON_DIR[kind]}/${name}.webp`);
}

export function titleOf(kind: RefKind, name: string): string {
	switch (kind) {
		case 'item':
		case 'fluid':
			return getItem(kind, name)?.title ?? name;
		case 'recipe':
			return pedia.recipes[name]?.title ?? name;
		case 'tech':
			return pedia.techs[name]?.title ?? name;
	}
}

/** Resolved URL of an entry's page. */
export function href(kind: RefKind, name: string): string {
	switch (kind) {
		case 'item':
			return resolve('/(pedia)/item/[name]', { name });
		case 'fluid':
			return resolve('/(pedia)/fluid/[name]', { name });
		case 'recipe':
			return resolve('/(pedia)/recipe/[name]', { name });
		case 'tech':
			return `${resolve('/tech')}?t=${encodeURIComponent(name)}`;
	}
}

/** Group (tab) an entry belongs to, for highlighting it in the browser panel. */
export function groupOfEntry(entry: GroupEntry): string | undefined {
	if (entry.kind === 'recipe') return pedia.recipes[entry.name]?.group;
	return getItem(entry.kind, entry.name)?.group;
}

// ------------------------------------------------------------------ formatting

export function fmtNumber(n: number): string {
	if (Number.isInteger(n)) return n.toLocaleString('en-US');
	return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** Short count for icon badges: 1500 -> "1.5k". */
export function fmtShort(n: number): string {
	if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
	if (n >= 10_000) return `${Math.round(n / 1000)}k`;
	if (n >= 1000) return `${+(n / 1000).toFixed(1)}k`;
	return fmtNumber(Math.round(n * 100) / 100);
}

export function fmtSeconds(s: number): string {
	if (s < 60) return `${fmtNumber(s)} s`;
	const m = Math.floor(s / 60);
	const r = Math.round(s % 60);
	if (m < 60) return r ? `${m} min ${r} s` : `${m} min`;
	const h = Math.floor(m / 60);
	return `${h} h ${m % 60} min`;
}

export function fmtTicks(ticks: number): string {
	return fmtSeconds(ticks / 60);
}

/** 1500000, 'W' -> "1.5 MW". */
function fmtSI(v: number, unit: string): string {
	const prefixes = ['', 'k', 'M', 'G', 'T'];
	let i = 0;
	while (Math.abs(v) >= 1000 && i < prefixes.length - 1) {
		v /= 1000;
		i++;
	}
	return `${fmtNumber(v)} ${prefixes[i]}${unit}`;
}

/** Display text of one quality stat value (see QualityStat for units). */
export function fmtStat(format: StatFormat, v: number | string): string {
	if (typeof v === 'string') return v;
	switch (format) {
		case 'percent':
			return `${fmtNumber(v * 100)}%`;
		case 'signedPercent':
			return `${v > 0 ? '+' : ''}${fmtNumber(v * 100)}%`;
		case 'power':
			return fmtSI(v, 'W');
		case 'energy':
			return fmtSI(v, 'J');
		case 'area':
			return `${fmtNumber(v)}×${fmtNumber(v)}`;
		case 'perSecond':
			return `${fmtNumber(v)}/s`;
		case 'perMinute':
			return `${fmtNumber(v)}/m`;
		case 'celsius':
			return `${fmtNumber(v)} °C`;
		case 'degPerSecond':
			return `${fmtNumber(Math.round(v * 10) / 10)}°/s`;
		case 'chunks':
			return `${fmtNumber(v)} ${v === 1 ? 'chunk' : 'chunks'}`;
		case 'kmh':
			return `${fmtNumber(Math.round(v * 10) / 10)} km/h`;
		case 'seconds':
			return fmtSeconds(v);
		case 'machines': {
			// Machines needed: "82.47 → 83" when fractional, "48" when not.
			const r = Math.round(v);
			return Math.abs(v - r) < 1e-6 ? fmtNumber(r) : `${fmtNumber(v)} → ${fmtNumber(Math.ceil(v))}`;
		}
		default:
			// Quality steps of 30% give values like 1.625; do not round those to 2 decimals.
			return v.toLocaleString('en-US', { maximumFractionDigits: 3 });
	}
}

/** Badge text for an ingredient/product slot. */
export function amountBadge(a: Amount): string {
	return fmtShort(a.amount + (a.extra ?? 0));
}

/** Long description of an amount, e.g. "25% × 1", "1.25 (expected)", "500 °C". */
export function amountDetail(a: Amount): string {
	const parts: string[] = [];
	const n = a.amount + (a.extra ?? 0);
	parts.push(
		a.probability !== undefined
			? `${fmtNumber(a.probability * 100)}% × ${fmtNumber(n)}`
			: fmtNumber(n)
	);
	if (a.temperature !== undefined) parts.push(`${fmtNumber(a.temperature)} °C`);
	if (a.minTemperature !== undefined || a.maxTemperature !== undefined) {
		parts.push(`${a.minTemperature ?? '…'}–${a.maxTemperature ?? '…'} °C`);
	}
	return parts.join(', ');
}

// ------------------------------------------------------------------ search

const KIND_RANK: Record<SearchEntry['kind'], number> = { item: 0, fluid: 1, recipe: 2, tech: 3 };

/**
 * Ranks entries for a query: every whitespace-separated token must match.
 * Title prefix > word prefix > substring > internal name substring.
 */
export function searchEntries(query: string, limit = 12): SearchEntry[] {
	const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
	if (!tokens.length) return [];
	const scored: { e: SearchEntry; score: number }[] = [];
	for (const e of pedia.search) {
		let score = 0;
		let ok = true;
		for (const t of tokens) {
			const i = e.key.indexOf(t);
			if (i === 0) score += 0;
			else if (i > 0 && /[\s\-(]/.test(e.key[i - 1])) score += 1;
			else if (i > 0) score += 3;
			else if (e.name.includes(t)) score += 4;
			else {
				ok = false;
				break;
			}
		}
		if (ok) scored.push({ e, score });
	}
	scored.sort(
		(a, b) =>
			a.score - b.score ||
			KIND_RANK[a.e.kind] - KIND_RANK[b.e.kind] ||
			a.e.key.length - b.e.key.length ||
			a.e.key.localeCompare(b.e.key)
	);
	return scored.slice(0, limit).map((s) => s.e);
}
