<script lang="ts">
	import { fmtNumber, fmtSeconds, fmtShort, href, iconOf, iconUrl, pedia } from '#lib/data.js';
	import { chainCost } from '#lib/techgraph.js';
	import { tip } from '#lib/tooltip.svelte.js';
	import Slot from './Slot.svelte';

	let { name }: { name: string } = $props();

	let tech = $derived(pedia.techs[name]);
	let chain = $derived(chainCost(name));
	let recipes = $derived(
		tech.effects.flatMap((e) =>
			e.type === 'unlock-recipe' && pedia.recipes[e.recipe] ? [e.recipe] : []
		)
	);
	let modifiers = $derived(tech.effects.flatMap((e) => (e.type === 'modifier' ? [e] : [])));
</script>

<aside class="details frame" aria-label="Technology details">
	<div class="frame-title"><h2>{tech.title}</h2></div>

	<div class="scroll">
		<div class="top">
			<img class="big" src={iconOf('tech', name)} alt="" width="112" height="112" />
			<div>
				{#if tech.description}
					<p class="desc">{tech.description}</p>
				{/if}
				{#if tech.maxLevel}
					<p class="muted">
						Repeatable up to level {tech.maxLevel === 'infinite' ? '∞' : tech.maxLevel}
					</p>
				{/if}
				{#if tech.essential}
					<p class="muted">Essential technology</p>
				{/if}
			</div>
		</div>

		<section>
			<h3>Cost</h3>
			{#if tech.cost}
				<div class="inset cost">
					<div class="row">
						{#each tech.cost.ingredients as [pack, amount] (pack)}
							<Slot
								kind="item"
								name={pack}
								size="sm"
								dark
								badge={amount > 1 ? String(amount) : undefined}
							/>
						{/each}
						<span class="times">×</span>
						<strong class="count">
							{tech.cost.count !== undefined ? fmtNumber(tech.cost.count) : '?'}
						</strong>
					</div>
					{#if tech.cost.formula}
						<div class="muted small">
							Count formula <code>{tech.cost.formula}</code> at level {tech.cost.level}
						</div>
					{/if}
					<div class="muted small">
						{fmtNumber(tech.cost.time)} s per unit{#if tech.cost.count !== undefined}
							· {fmtSeconds(tech.cost.count * tech.cost.time)} total at lab speed 1{/if}
					</div>
				</div>
			{:else if tech.trigger}
				<div class="inset trigger">
					{#if tech.trigger.ref}
						<img src={iconUrl(tech.trigger.ref.icon)} alt="" width="32" height="32" />
					{/if}
					<span>{tech.trigger.text}</span>
				</div>
			{/if}
		</section>

		{#if recipes.length || modifiers.length}
			<section>
				<h3>Effects</h3>
				{#if recipes.length}
					<div class="row">
						{#each recipes as r (r)}
							<Slot kind="recipe" name={r} />
						{/each}
					</div>
				{/if}
				{#if modifiers.length}
					<ul class="mods">
						{#each modifiers as m, i (i)}
							<li>
								{#if m.icon}
									<img src={iconUrl(m.icon)} alt="" width="24" height="24" />
								{:else}
									<span class="noicon" aria-hidden="true">+</span>
								{/if}
								{m.text}
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		{#if tech.prerequisites.length}
			<section>
				<h3>Required technologies</h3>
				<div class="chips">
					{#each tech.prerequisites as t (t)}
						<a class="chip" href={href('tech', t)}>
							<img src={iconOf('tech', t)} alt="" width="28" height="28" />
							{pedia.techs[t]?.title ?? t}
						</a>
					{/each}
				</div>
			</section>
		{/if}

		{#if tech.successors.length}
			<section>
				<h3>Leads to</h3>
				<div class="chips">
					{#each tech.successors as t (t)}
						<a class="chip" href={href('tech', t)}>
							<img src={iconOf('tech', t)} alt="" width="28" height="28" />
							{pedia.techs[t]?.title ?? t}
						</a>
					{/each}
				</div>
			</section>
		{/if}

		<section>
			<h3>Total including prerequisites</h3>
			<div class="inset cost">
				<div class="muted small">
					{chain.techs} technologies{chain.triggers ? ` (${chain.triggers} by trigger)` : ''}
					{#if chain.time}· {fmtSeconds(chain.time)} at lab speed 1{/if}
				</div>
				{#if chain.packs.length}
					<div class="row">
						{#each chain.packs as [pack, amount] (pack)}
							<span
								class="total"
								{@attach tip({
									title: pedia.items[pack]?.title ?? pack,
									detail: fmtNumber(amount)
								})}
							>
								<Slot kind="item" name={pack} size="sm" dark badge={fmtShort(amount)} />
							</span>
						{/each}
					</div>
				{/if}
			</div>
		</section>
	</div>
</aside>

<style>
	.details {
		display: flex;
		flex-direction: column;
		min-height: 0;
		padding-bottom: 4px;
	}
	h2 {
		font-size: 1.15rem;
	}
	.scroll {
		overflow-y: auto;
		min-height: 0;
		display: grid;
		gap: 14px;
		align-content: start;
		padding: 2px 4px 12px 2px;
	}
	.top {
		display: flex;
		gap: 12px;
		align-items: flex-start;
	}
	.big {
		flex: none;
		background: var(--c-inset-2);
		box-shadow: var(--shadow-inset);
		border-radius: 3px;
		padding: 4px;
	}
	p {
		margin: 0 0 6px;
	}
	.desc {
		white-space: pre-line;
	}
	section {
		display: grid;
		gap: 6px;
	}
	h3 {
		font-size: 1rem;
	}
	.cost {
		display: grid;
		gap: 6px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
	}
	.times {
		margin-inline: 4px;
		color: var(--c-muted);
	}
	.count {
		font-size: 1.1rem;
	}
	.small {
		font-size: 0.85rem;
	}
	code {
		font-family: ui-monospace, monospace;
		color: var(--c-text);
	}
	.trigger {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.mods {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 4px;
	}
	.mods li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.noicon {
		display: inline-grid;
		place-items: center;
		width: 24px;
		height: 24px;
		color: var(--c-green);
		font-weight: 700;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 2px 8px 2px 2px;
		background: var(--c-inset-2);
		border-radius: 2px;
		box-shadow: 0 0 0 1px var(--c-edge-dark);
		font-size: 0.9rem;
	}
	.chip:hover {
		background: #3d3a33;
	}
	.total {
		display: inline-flex;
	}
</style>
