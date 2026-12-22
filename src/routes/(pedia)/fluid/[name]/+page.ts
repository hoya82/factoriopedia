import { error } from '@sveltejs/kit';
import { pedia } from '#lib/data.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () => Object.keys(pedia.fluids).map((name) => ({ name }));

export const load: PageLoad = ({ params }) => {
	const item = pedia.fluids[params.name];
	if (!item) error(404, 'Unknown fluid');
	return { item, entry: { kind: 'fluid' as const, name: item.name } };
};
