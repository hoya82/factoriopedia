import { error } from '@sveltejs/kit';
import { pedia } from '#lib/data.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () => Object.keys(pedia.items).map((name) => ({ name }));

export const load: PageLoad = ({ params }) => {
	const item = pedia.items[params.name];
	if (!item) error(404, 'Unknown item');
	return { item, entry: { kind: 'item' as const, name: item.name } };
};
