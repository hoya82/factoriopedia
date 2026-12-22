<script lang="ts">
	import { groupOfEntry, iconUrl, pedia } from '#lib/data.js';
	import type { GroupEntry } from '#lib/types.js';
	import Slot from './Slot.svelte';

	interface Props {
		/** Entry whose page is open, highlighted in the grid. */
		current?: GroupEntry;
	}

	let { current }: Props = $props();

	const id = $props.id();
	const groups = pedia.groups;

	// Follows the open entry's group, but the user can switch tabs freely.
	let tab = $derived((current && groupOfEntry(current)) ?? groups[0].name);
	let group = $derived(groups.find((g) => g.name === tab) ?? groups[0]);

	let tabEls: HTMLButtonElement[] = $state([]);

	function onTabKeydown(e: KeyboardEvent, i: number) {
		let next = -1;
		if (e.key === 'ArrowRight') next = (i + 1) % groups.length;
		else if (e.key === 'ArrowLeft') next = (i - 1 + groups.length) % groups.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = groups.length - 1;
		if (next < 0) return;
		e.preventDefault();
		tab = groups[next].name;
		tabEls[next]?.focus();
	}
</script>

<nav class="browser frame" aria-label="Factoriopedia">
	<div class="frame-title"><h2>Factoriopedia</h2></div>

	<div class="tabs" role="tablist" aria-label="Item groups">
		{#each groups as g, i (g.name)}
			<button
				bind:this={tabEls[i]}
				id="{id}-tab-{g.name}"
				class="tab"
				role="tab"
				type="button"
				aria-selected={g.name === tab}
				aria-controls="{id}-panel"
				tabindex={g.name === tab ? 0 : -1}
				title={g.title}
				onclick={() => (tab = g.name)}
				onkeydown={(e) => onTabKeydown(e, i)}
			>
				<img
					src={iconUrl(`icons/item-group/${g.name}.webp`)}
					alt={g.title}
					width="48"
					height="48"
				/>
			</button>
		{/each}
	</div>

	<div class="grid inset" id="{id}-panel" role="tabpanel" aria-labelledby="{id}-tab-{group.name}">
		<h3 class="group-title">{group.title}</h3>
		{#each group.subgroups as sub (sub.name)}
			<div class="row">
				{#each sub.entries as e (e.kind + e.name)}
					<Slot
						kind={e.kind}
						name={e.name}
						current={current?.kind === e.kind && current?.name === e.name}
					/>
				{/each}
			</div>
		{/each}
	</div>
</nav>

<style>
	.browser {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	h2 {
		font-size: 1.15rem;
	}
	.tabs {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: 4px;
		margin-bottom: 8px;
	}
	.tab {
		display: grid;
		place-items: center;
		height: 64px;
		padding: 0;
		border: 0;
		border-radius: 3px;
		cursor: pointer;
		background: linear-gradient(#8f8e8f, #6a696a);
		box-shadow:
			0 0 0 1px var(--c-edge-dark),
			inset 0 1px 0 rgb(255 255 255 / 0.3);
	}
	.tab:hover {
		background: linear-gradient(#ffd18a, var(--c-accent));
	}
	.tab[aria-selected='true'] {
		background: linear-gradient(#c9c7c9, #a3a1a3);
		box-shadow:
			0 0 0 1px var(--c-edge-dark),
			inset 0 -3px 0 var(--c-accent),
			inset 0 1px 0 #fff;
	}
	.grid {
		overflow: hidden auto;
		/* Keep room for the scrollbar so the 10-column rows never overflow sideways. */
		scrollbar-gutter: stable;
		min-height: 0;
		flex: 1;
		padding: 8px;
	}
	.group-title {
		font-size: 0.95rem;
		margin: 0 0 6px 2px;
	}
	.row {
		display: grid;
		grid-template-columns: repeat(10, 40px);
		gap: 2px;
		margin-bottom: 6px;
	}
</style>
