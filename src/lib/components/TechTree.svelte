<script lang="ts">
	import { untrack } from 'svelte';
	import { fmtShort, iconOf, iconUrl, pedia } from '#lib/data.js';
	import layoutJson from '#lib/generated/techtree.json';
	import { PanZoom } from '#lib/panzoom.svelte.js';
	import { ancestorsOf } from '#lib/techgraph.js';
	import type { TechTreeLayout } from '#lib/types.js';

	interface Props {
		selected?: string;
		onselect: (name: string) => void;
	}

	let { selected, onselect }: Props = $props();

	const layout = layoutJson as unknown as TechTreeLayout;
	const W = layout.nodeWidth;
	const H = layout.nodeHeight;
	const PAD = 40;
	const nodes = Object.entries(layout.nodes).map(([name, p]) => ({
		name,
		x: p.x + PAD,
		y: p.y + PAD,
		tech: pedia.techs[name]
	}));
	const edges = layout.edges.map((e) => ({
		...e,
		d: e.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x + PAD} ${y + PAD}`).join(' ')
	}));

	const TRIGGER_VERB: Record<string, string> = {
		'craft-item': 'Craft',
		'craft-fluid': 'Produce',
		'mine-entity': 'Mine',
		'build-entity': 'Build',
		'send-item-to-orbit': 'Launch',
		'create-space-platform': 'Platform',
		'capture-spawner': 'Capture'
	};

	const pz = new PanZoom();

	let ancestors = $derived(selected ? ancestorsOf(selected) : new Set<string>());
	let successors = $derived(new Set(selected ? (pedia.techs[selected]?.successors ?? []) : []));

	function nodeState(name: string): string | undefined {
		if (!selected) return undefined;
		if (name === selected) return 'selected';
		if (ancestors.has(name)) return 'prereq';
		if (successors.has(name)) return 'next';
		return 'dim';
	}

	function edgeState(from: string, to: string): string | undefined {
		if (!selected) return undefined;
		if (ancestors.has(from) && (to === selected || ancestors.has(to))) return 'prereq';
		if (from === selected && successors.has(to)) return 'next';
		return 'dim';
	}

	// Highlighted edges are drawn last so they sit on top of the others.
	let sortedEdges = $derived(
		selected
			? [...edges].sort(
					(a, b) =>
						Number(edgeState(a.from, a.to) !== 'dim') - Number(edgeState(b.from, b.to) !== 'dim')
				)
			: edges
	);

	function centerOnNode(name: string, animate = true, k?: number) {
		const n = layout.nodes[name];
		if (!n) return;
		pz.centerOn(n.x + PAD + W / 2, n.y + PAD + H / 2, k, animate);
	}

	/** Root technologies (no prerequisites): the top of the tree. */
	const roots = nodes.filter((n) => !n.tech.prerequisites.length);
	const rootsX = roots.reduce((s, n) => s + n.x + W / 2, 0) / Math.max(1, roots.length);

	/** Set when the user clicks a node, so selecting it does not move the view. */
	let clicked: string | undefined;

	function revealNode(name: string) {
		const n = layout.nodes[name];
		if (n && !pz.isVisible(n.x + PAD, n.y + PAD, W, H)) centerOnNode(name);
	}

	// Initial view, once the viewport has a size. (`ready` only gates the effects below;
	// it does not need to be reactive.)
	let ready = false;
	$effect(() => {
		if (ready || pz.vw === 0) return;
		untrack(() => {
			if (selected && layout.nodes[selected]) centerOnNode(selected, false, 0.9);
			else {
				// Start at the top of the tree, centred on the first technologies.
				pz.k = 0.8;
				pz.x = pz.vw / 2 - rootsX * pz.k;
				pz.y = 16;
			}
			ready = true;
		});
	});

	// Bring a technology selected from elsewhere (search box, links in the details panel)
	// into view, zooming in if the tree is zoomed out too far to read it.
	$effect(() => {
		const name = selected;
		if (!ready || !name) return;
		untrack(() => {
			if (name === clicked) return;
			const n = layout.nodes[name];
			if (!n) return;
			if (pz.k < 0.5) centerOnNode(name, true, 0.8);
			else revealNode(name);
		});
	});

	function fitAll() {
		pz.fit(0, 0, layout.width + PAD * 2, layout.height + PAD * 2);
	}

	function onkeydown(e: KeyboardEvent) {
		const step = 80;
		switch (e.key) {
			case 'ArrowLeft':
				pz.panBy(step, 0);
				break;
			case 'ArrowRight':
				pz.panBy(-step, 0);
				break;
			case 'ArrowUp':
				pz.panBy(0, step);
				break;
			case 'ArrowDown':
				pz.panBy(0, -step);
				break;
			case '+':
			case '=':
				pz.zoomBy(1.25);
				break;
			case '-':
				pz.zoomBy(0.8);
				break;
			case '0':
				fitAll();
				break;
			default:
				return;
		}
		e.preventDefault();
	}
</script>

<div class="tree">
	<!-- Focusable region so the keyboard can pan and zoom the tree. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		class={['viewport', { dragging: pz.dragging }]}
		role="region"
		aria-label="Technology tree. Arrow keys pan, plus and minus zoom, 0 fits the whole tree."
		tabindex="0"
		bind:clientWidth={pz.vw}
		bind:clientHeight={pz.vh}
		{onkeydown}
		{@attach pz.attach}
	>
		<div
			class={['surface', { animate: pz.animate, far: pz.k < 0.45 }]}
			style:width="{layout.width + PAD * 2}px"
			style:height="{layout.height + PAD * 2}px"
			style:transform={pz.transform}
		>
			<svg width={layout.width + PAD * 2} height={layout.height + PAD * 2} aria-hidden="true">
				{#each sortedEdges as e (e.from + '>' + e.to)}
					<path d={e.d} class={edgeState(e.from, e.to)} />
				{/each}
			</svg>

			{#each nodes as n (n.name)}
				{const st = $derived(nodeState(n.name))}
				<button
					type="button"
					class={['node', st]}
					style:left="{n.x}px"
					style:top="{n.y}px"
					style:width="{W}px"
					style:height="{H}px"
					aria-pressed={n.name === selected}
					onclick={() => {
						clicked = n.name;
						onselect(n.name);
					}}
					onfocus={() => revealNode(n.name)}
				>
					<img
						class="icon"
						src={iconOf('tech', n.name)}
						alt=""
						width="84"
						height="84"
						loading="lazy"
					/>
					<span class="title">{n.tech.title}</span>
					<span class="cost">
						{#if n.tech.cost}
							<span class="packs">
								{#each n.tech.cost.ingredients as [pack] (pack)}
									<img src={iconOf('item', pack)} alt="" width="14" height="14" loading="lazy" />
								{/each}
							</span>
							<span class="count">
								{n.tech.cost.count !== undefined ? fmtShort(n.tech.cost.count) : '?'}{n.tech.cost
									.formula
									? '+'
									: ''}
							</span>
						{:else if n.tech.trigger}
							{#if n.tech.trigger.ref}
								<img
									src={iconUrl(n.tech.trigger.ref.icon)}
									alt=""
									width="14"
									height="14"
									loading="lazy"
								/>
							{/if}
							<span class="count">{TRIGGER_VERB[n.tech.trigger.type] ?? 'Trigger'}</span>
						{/if}
					</span>
				</button>
			{/each}
		</div>
	</div>

	<div class="toolbar" role="toolbar" aria-label="Tree view">
		<button type="button" class="btn" onclick={() => pz.zoomBy(1.25)} aria-label="Zoom in">
			+
		</button>
		<span class="zoom">{Math.round(pz.k * 100)}%</span>
		<button type="button" class="btn" onclick={() => pz.zoomBy(0.8)} aria-label="Zoom out">
			−
		</button>
		<button type="button" class="btn" onclick={fitAll}>Fit</button>
		{#if selected}
			<button
				type="button"
				class="btn"
				onclick={() => centerOnNode(selected, true, Math.max(pz.k, 0.8))}
			>
				Center selected
			</button>
		{/if}
	</div>

	{#if selected}
		<ul class="legend" aria-label="Legend">
			<li><span class="sw selected"></span>Selected</li>
			<li><span class="sw prereq"></span>Required ({ancestors.size})</li>
			<li><span class="sw next"></span>Unlocks next ({successors.size})</li>
		</ul>
	{/if}
</div>

<style>
	.tree {
		position: relative;
		height: 100%;
		min-height: 0;
	}
	.viewport {
		position: absolute;
		inset: 0;
		overflow: hidden;
		touch-action: none;
		cursor: grab;
		background:
			linear-gradient(rgb(255 255 255 / 0.025) 1px, transparent 1px) 0 0 / 40px 40px,
			linear-gradient(90deg, rgb(255 255 255 / 0.025) 1px, transparent 1px) 0 0 / 40px 40px,
			#1b1a1b;
		box-shadow: var(--shadow-inset);
	}
	.viewport:focus-visible {
		outline-offset: -2px;
	}
	.viewport.dragging {
		cursor: grabbing;
	}
	.surface {
		position: absolute;
		top: 0;
		left: 0;
		transform-origin: 0 0;
	}
	.surface.animate {
		transition: transform 300ms ease-out;
	}
	@media (prefers-reduced-motion: reduce) {
		.surface.animate {
			transition: none;
		}
	}
	svg {
		position: absolute;
		inset: 0;
		overflow: visible;
	}
	path {
		fill: none;
		stroke: #6b6a6b;
		stroke-width: 2;
	}
	path.dim {
		stroke: #3a393a;
	}
	path.prereq {
		stroke: #e0b33a;
		stroke-width: 3;
	}
	path.next {
		stroke: #5eb663;
		stroke-width: 3;
	}

	.node {
		position: absolute;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding: 6px 4px 4px;
		font: inherit;
		color: var(--c-text);
		background: linear-gradient(#5c5b5c, #3c3b3c 55%, #333233);
		border: 0;
		border-radius: 3px;
		box-shadow:
			0 0 0 1px var(--c-edge-dark),
			inset 0 1px 0 rgb(255 255 255 / 0.2);
		cursor: pointer;
		transition: opacity 120ms;
	}
	.node:hover {
		background: linear-gradient(#8a7c62, #5a4f3b 55%, #463d2d);
	}
	.node:focus-visible {
		outline: 3px solid var(--c-accent);
		outline-offset: 2px;
	}
	.node.selected {
		background: linear-gradient(#ffd18a, #f6a01a 45%, #b36f08);
		color: #1b1b1b;
		box-shadow:
			0 0 0 2px #000,
			0 0 18px 4px rgb(246 160 26 / 0.6);
	}
	.node.prereq {
		background: linear-gradient(#a58a3c, #6f5a20 55%, #574614);
	}
	.node.next {
		background: linear-gradient(#5f9a5c, #3c6b39 55%, #2f552d);
	}
	.node.dim {
		opacity: 0.35;
	}
	.icon {
		width: 84px;
		height: 84px;
		flex: none;
		pointer-events: none;
	}
	.title {
		font-size: 12px;
		line-height: 1.15;
		text-align: center;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		min-height: 2.3em;
	}
	.cost {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		margin-top: auto;
		width: 100%;
		min-height: 16px;
	}
	.packs {
		display: flex;
	}
	.packs img + img {
		margin-left: -4px;
	}
	.count {
		font-size: 12px;
		font-weight: 700;
	}
	.far .title,
	.far .cost {
		visibility: hidden;
	}

	.toolbar {
		position: absolute;
		top: 10px;
		left: 10px;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px;
		background: rgb(49 48 49 / 0.92);
		box-shadow: var(--shadow-frame);
		border-radius: 3px;
	}
	.zoom {
		min-width: 3.5em;
		text-align: center;
		font-size: 0.85rem;
	}
	.legend {
		position: absolute;
		bottom: 10px;
		left: 10px;
		display: flex;
		gap: 14px;
		margin: 0;
		padding: 6px 10px;
		list-style: none;
		font-size: 0.85rem;
		background: rgb(49 48 49 / 0.92);
		box-shadow: var(--shadow-frame);
		border-radius: 3px;
	}
	.legend li {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.sw {
		width: 14px;
		height: 14px;
		border-radius: 2px;
		box-shadow: 0 0 0 1px #000;
	}
	.sw.selected {
		background: var(--c-accent);
	}
	.sw.prereq {
		background: #a58a3c;
	}
	.sw.next {
		background: #5f9a5c;
	}
</style>
