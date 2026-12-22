import { error } from '@sveltejs/kit';
import { pedia } from '#lib/data.js';
import type { EntryGenerator, PageLoad } from './$types';

export const entries: EntryGenerator = () => Object.keys(pedia.recipes).map((name) => ({ name }));

export const load: PageLoad = ({ params }) => {
	const recipe = pedia.recipes[params.name];
	if (!recipe) error(404, 'Unknown recipe');
	return { recipe, entry: { kind: 'recipe' as const, name: recipe.name } };
};
