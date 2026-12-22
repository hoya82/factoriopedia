<script lang="ts">
	import { href, titleOf } from '#lib/data.js';
	import RecipeView from '#lib/components/RecipeView.svelte';
	import Slot from '#lib/components/Slot.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let recipe = $derived(data.recipe);
</script>

<svelte:head>
	<title>{recipe.title} (recipe) · Factoriopedia</title>
</svelte:head>

<article class="view">
	<header class="frame head">
		<Slot kind="recipe" name={recipe.name} size="lg" plain dark />
		<div>
			<h1>{recipe.title}</h1>
			<div class="muted">{recipe.recycling ? 'Recycling recipe' : 'Recipe'}</div>
		</div>
	</header>

	<div class="frame body">
		{#if recipe.description}
			<p class="desc">{recipe.description}</p>
		{/if}

		<RecipeView {recipe} />

		<div class="lists">
			<section>
				<h2>Ingredients</h2>
				<ul>
					{#each recipe.ingredients as a (a.kind + a.name)}
						<li>
							<Slot kind={a.kind} name={a.name} size="sm" />
							<a href={href(a.kind, a.name)}>{titleOf(a.kind, a.name)}</a>
						</li>
					{/each}
				</ul>
			</section>
			<section>
				<h2>Products</h2>
				<ul>
					{#each recipe.products as a (a.kind + a.name)}
						<li>
							<Slot kind={a.kind} name={a.name} size="sm" />
							<a href={href(a.kind, a.name)}>{titleOf(a.kind, a.name)}</a>
						</li>
					{/each}
				</ul>
			</section>
		</div>
	</div>
</article>

<style>
	.view {
		display: grid;
		gap: 12px;
		max-width: 980px;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 12px 16px;
	}
	h1 {
		font-size: 1.6rem;
	}
	h2 {
		font-size: 1.05rem;
		margin-bottom: 6px;
	}
	.body {
		display: grid;
		gap: 16px;
	}
	.desc {
		margin: 0;
		white-space: pre-line;
	}
	.lists {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 16px;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 4px;
	}
	li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
</style>
