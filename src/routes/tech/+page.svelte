<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { href, pedia } from '#lib/data.js';
	import TechDetails from '#lib/components/TechDetails.svelte';
	import TechTree from '#lib/components/TechTree.svelte';

	let selected = $derived.by(() => {
		const t = page.url.searchParams.get('t');
		return t && pedia.techs[t] ? t : undefined;
	});

	function onselect(name: string) {
		// Clicking the selected technology again clears the selection.
		const target = name === selected ? resolve('/tech') : href('tech', name);
		goto(target, { reset: false });
	}
</script>

<svelte:head>
	<title>{selected ? `${pedia.techs[selected].title} · ` : ''}Technologies · Factoriopedia</title>
</svelte:head>

<div class="techpage">
	<TechTree {selected} {onselect} />
	{#if selected}
		<TechDetails name={selected} />
	{:else}
		<aside class="frame hint">
			<div class="frame-title"><h2>Technologies</h2></div>
			<div class="inset">
				<p>
					{Object.keys(pedia.techs).length} technologies of Factorio {pedia.version} with Space Age.
				</p>
				<p class="muted">
					Click a technology to see its cost, effects and the chain of technologies it requires.
					Drag to pan, use the mouse wheel to zoom.
				</p>
			</div>
		</aside>
	{/if}
</div>

<style>
	.techpage {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 400px;
		gap: 12px;
		height: 100%;
		padding: 12px;
	}
	.hint p {
		margin: 0 0 6px;
	}
	h2 {
		font-size: 1.15rem;
	}
	@media (width < 900px) {
		.techpage {
			grid-template-columns: 1fr;
			grid-template-rows: 60vh auto;
			height: auto;
		}
	}
</style>
