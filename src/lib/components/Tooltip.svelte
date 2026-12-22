<script lang="ts">
	import { tooltip } from '#lib/tooltip.svelte.js';

	let el = $state<HTMLDivElement>();
	let size = $state({ w: 0, h: 0 });

	const GAP = 6;

	let pos = $derived.by(() => {
		const r = tooltip.rect;
		if (!r) return { x: 0, y: 0 };
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		let x = r.left + r.width / 2 - size.w / 2;
		x = Math.max(4, Math.min(x, vw - size.w - 4));
		// Prefer below the anchor, flip above when there is no room.
		let y = r.bottom + GAP;
		if (y + size.h > vh - 4) y = Math.max(4, r.top - GAP - size.h);
		return { x, y };
	});

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && tooltip.content) tooltip.hide();
	}
</script>

<svelte:window {onkeydown} onscroll={() => tooltip.hide()} />

{#if tooltip.content}
	<div
		class="tooltip"
		aria-hidden="true"
		bind:this={el}
		bind:clientWidth={size.w}
		bind:clientHeight={size.h}
		style:translate="{pos.x}px {pos.y}px"
		onpointerenter={() => tooltip.keep()}
		onpointerleave={() => tooltip.hideSoon()}
	>
		<div class="title">{tooltip.content.title}</div>
		{#if tooltip.content.detail}
			<div class="detail">{tooltip.content.detail}</div>
		{/if}
	</div>
{/if}

<style>
	.tooltip {
		position: fixed;
		top: 0;
		left: 0;
		z-index: 1000;
		max-width: 320px;
		padding: 4px 10px 6px;
		background: rgb(36 35 36 / 0.96);
		box-shadow:
			0 0 0 1px var(--c-edge-dark),
			inset 0 0 0 1px #5a595a,
			0 4px 12px rgb(0 0 0 / 0.6);
		border-radius: 2px;
		pointer-events: auto;
	}
	.title {
		color: var(--c-heading);
		font-weight: 700;
		white-space: nowrap;
	}
	.detail {
		color: var(--c-muted);
		font-size: 0.85rem;
		white-space: pre-line;
	}
</style>
