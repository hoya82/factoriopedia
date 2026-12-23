<script lang="ts">
	import { fmtNumber, fmtTicks, href, iconUrl, pedia } from '#lib/data.js';
	import { tip } from '#lib/tooltip.svelte.js';
	import type { Item } from '#lib/types.js';
	import PowerCalculator from './PowerCalculator.svelte';
	import QualityStats from './QualityStats.svelte';
	import RecipeView from './RecipeView.svelte';
	import Slot from './Slot.svelte';

	let { item }: { item: Item } = $props();

	const SOURCE_LABEL = {
		mining: 'Mined from',
		harvest: 'Harvested from',
		pump: 'Pumped from',
		asteroid: 'Collected from'
	} as const;

	let produced = $derived(item.producedBy.map((r) => pedia.recipes[r]).filter(Boolean));
	let recycling = $derived(item.recycledBy ? pedia.recipes[item.recycledBy] : undefined);
	let sourceGroups = $derived(
		(['mining', 'harvest', 'pump', 'asteroid'] as const)
			.map((kind) => ({ kind, list: item.sources.filter((s) => s.kind === kind) }))
			.filter((g) => g.list.length)
	);
	/** Keys of the per-quality stats, which replace the plain rows for the same values. */
	let statKeys = $derived(new Set(item.stats?.map((s) => s.key)));
	let plant = $derived(pedia.power[item.name]);
	// Only what the game shows: the prototype type (ammo, rail-planner...) is internal.
	let typeLabel = $derived(item.kind === 'fluid' ? 'Fluid' : 'Item');
</script>

<article class="view">
	<header class="frame head">
		<Slot kind={item.kind} name={item.name} size="lg" plain dark />
		<div>
			<h1>{item.title}</h1>
			<div class="muted">{typeLabel}</div>
		</div>
	</header>

	<div class="frame body">
		{#if item.description}
			<p class="desc">{item.description}</p>
		{/if}

		<dl class="props inset">
			{#if item.stackSize}
				<dt>Stack size</dt>
				<dd>{fmtNumber(item.stackSize)}</dd>
			{/if}
			{#if item.weight}
				<dt>Weight</dt>
				<dd>{fmtNumber(item.weight / 1000)} kg</dd>
			{/if}
			{#if item.rocketCapacity !== undefined}
				<dt>Rocket capacity</dt>
				<dd>
					{#if item.rocketCapacity}
						{fmtNumber(item.rocketCapacity)}
					{:else}
						<span class="muted">
							Too heavy to launch (limit {fmtNumber(pedia.rocketLiftWeight / 1000)} kg)
						</span>
					{/if}
				</dd>
			{/if}
			{#if item.fuelValue}
				<dt>Fuel value</dt>
				<dd>{item.fuelValue}{item.fuelCategories ? ` (${item.fuelCategories.join(', ')})` : ''}</dd>
			{/if}
			{#if item.spoilTicks}
				<dt>Spoils</dt>
				<dd class="inline">
					{#if !statKeys.has('spoil_time')}after {fmtTicks(item.spoilTicks)}{/if}
					{#if item.spoilResult}
						into <Slot kind="item" name={item.spoilResult} size="sm" />
					{/if}
				</dd>
			{/if}
			{#if item.burntResult}
				<dt>Spent result</dt>
				<dd><Slot kind="item" name={item.burntResult} size="sm" /></dd>
			{/if}
			{#if item.crafter && !statKeys.has('crafting_speed')}
				<dt>Crafting speed</dt>
				<dd>{fmtNumber(item.crafter.speed)}</dd>
			{/if}
			{#if item.defaultTemperature !== undefined}
				<dt>Temperature</dt>
				<dd>
					{fmtNumber(item.defaultTemperature)} °C{item.maxTemperature !== undefined
						? ` (max ${fmtNumber(item.maxTemperature)} °C)`
						: ''}
				</dd>
			{/if}
			{#if item.resistances}
				<dt>Resistances</dt>
				<dd>
					<ul class="resistances">
						{#each item.resistances as r (r.type)}
							<li>{r.title} {fmtNumber(r.decrease)}/{fmtNumber(r.percent * 100)}%</li>
						{/each}
					</ul>
				</dd>
			{/if}
			{#if item.researchUses}
				<dt>Research</dt>
				<dd>
					Used by {item.researchUses} technologies
					{#if pedia.techs[item.name]}
						· <a href={href('tech', item.name)}>see in tree</a>
					{/if}
				</dd>
			{/if}
		</dl>

		{#if item.stats}
			<section>
				<h2>Stats by quality</h2>
				<QualityStats stats={item.stats} />
			</section>
		{/if}

		{#if sourceGroups.length}
			<section>
				<h2>Obtained from</h2>
				{#each sourceGroups as g (g.kind)}
					<div class="sources inset">
						<span class="label">{SOURCE_LABEL[g.kind]}</span>
						{#each g.list as s (s.entity)}
							<span
								class="src"
								role="img"
								aria-label={s.title}
								{@attach tip({
									title: s.title,
									detail: [
										s.amount ? `${fmtNumber(s.amount)} per cycle` : '',
										s.time ? `Mining time ${fmtNumber(s.time)} s` : '',
										s.requiredFluid
											? `Requires ${fmtNumber(s.requiredFluid.amount)} ${pedia.fluids[s.requiredFluid.name]?.title ?? s.requiredFluid.name}`
											: ''
									]
										.filter(Boolean)
										.join('\n')
								})}
							>
								<img src={iconUrl(s.icon)} alt="" width="32" height="32" loading="lazy" />
							</span>
						{/each}
					</div>
				{/each}
			</section>
		{/if}

		{#if produced.length}
			<section>
				<h2>Recipes <span class="count">{produced.length}</span></h2>
				{#each produced as r (r.name)}
					<RecipeView recipe={r} showTitle highlight={item.name} />
				{/each}
			</section>
		{/if}

		{#if item.consumedBy.length}
			<section>
				<h2>Used in <span class="count">{item.consumedBy.length}</span></h2>
				<div class="uses inset">
					{#each item.consumedBy as r (r)}
						<Slot kind="recipe" name={r} />
					{/each}
				</div>
			</section>
		{/if}

		{#if recycling}
			<section>
				<h2>Recycling</h2>
				<RecipeView recipe={recycling} highlight={item.name} />
			</section>
		{/if}

		{#if plant}
			<section>
				<h2>Rate calculator</h2>
				<!-- Keyed so the inputs start over on another generator's page. -->
				{#key plant.generator}
					<PowerCalculator {plant} />
				{/key}
			</section>
		{/if}

		{#if item.notes}
			<section>
				<h2>Notes</h2>
				{#each item.notes.text as line (line)}
					<p class="note">{line}</p>
				{/each}
				<QualityStats stats={item.notes.stats} />
			</section>
		{/if}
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
	.body {
		display: grid;
		gap: 16px;
	}
	.desc {
		margin: 0;
		white-space: pre-line;
	}
	.note {
		margin: 0;
		color: var(--c-muted);
	}
	section {
		display: grid;
		gap: 8px;
	}
	h2 {
		font-size: 1.15rem;
		display: flex;
		align-items: baseline;
		gap: 8px;
	}
	.count {
		font-size: 0.85rem;
		color: var(--c-muted);
	}
	.props {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 6px 18px;
		margin: 0;
		align-items: center;
	}
	.props:empty {
		display: none;
	}
	dt {
		color: var(--c-heading);
	}
	dd {
		margin: 0;
	}
	.inline {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}
	.resistances {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 14px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.sources {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
	}
	.sources .label {
		margin-right: 6px;
	}
	.src {
		display: inline-grid;
		place-items: center;
		width: 40px;
		height: 40px;
		background: var(--c-inset-2);
		box-shadow: 0 0 0 1px var(--c-edge-dark);
		border-radius: 2px;
	}
	.uses {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
	}
</style>
