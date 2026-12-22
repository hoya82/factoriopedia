<script lang="ts">
	import { resolve } from '$app/paths';
	import { pedia } from '#lib/data.js';
	import Slot from '#lib/components/Slot.svelte';

	const sciencePacks = Object.values(pedia.items)
		.filter((i) => i.subgroup === 'science-pack')
		.sort((a, b) => (a.order < b.order ? -1 : 1));

	const counts = {
		items: Object.keys(pedia.items).length,
		fluids: Object.keys(pedia.fluids).length,
		recipes: Object.values(pedia.recipes).filter((r) => !r.recycling).length,
		techs: Object.keys(pedia.techs).length
	};
</script>

<svelte:head>
	<title>Factoriopedia · Factorio {pedia.version} Space Age</title>
</svelte:head>

<article class="frame home">
	<div class="frame-title"><h1>Welcome</h1></div>
	<div class="inset intro">
		<p>
			A browser version of the in-game Factoriopedia for <strong>Factorio {pedia.version}</strong>
			with
			<strong>Space Age</strong>. Pick an entry on the left, or search by name with
			<kbd>/</kbd>.
		</p>
		<p class="muted">
			{counts.items} items · {counts.fluids} fluids · {counts.recipes} recipes · {counts.techs}
			technologies
		</p>
	</div>

	<section>
		<h2>Science packs</h2>
		<div class="row">
			{#each sciencePacks as p (p.name)}
				<Slot kind="item" name={p.name} />
			{/each}
		</div>
	</section>

	<p><a href={resolve('/tech')}>Open the technology tree →</a></p>
</article>

<style>
	.home {
		max-width: 980px;
		display: grid;
		gap: 14px;
	}
	h1 {
		font-size: 1.15rem;
	}
	h2 {
		font-size: 1.05rem;
		margin-bottom: 6px;
	}
	.intro p {
		margin: 0 0 6px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	kbd {
		font: inherit;
		border: 1px solid var(--c-edge-light);
		border-radius: 3px;
		padding: 0 6px;
	}
	p {
		margin: 0;
	}
</style>
