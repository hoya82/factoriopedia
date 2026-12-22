<script lang="ts">
	import { amountBadge, amountDetail, fmtNumber, href, iconOf, iconUrl, pedia } from '#lib/data.js';
	import { tip } from '#lib/tooltip.svelte.js';
	import type { Recipe, SurfaceCondition } from '#lib/types.js';
	import Slot from './Slot.svelte';

	interface Props {
		recipe: Recipe;
		/** Show the recipe name as a heading (when listed on an item page). */
		showTitle?: boolean;
		/** Entry to emphasise among ingredients/products. */
		highlight?: string;
	}

	let { recipe, showTitle = false, highlight }: Props = $props();

	let crafters = $derived(recipe.madeIn.map((c) => pedia.crafters[c]).filter(Boolean));

	function conditionText(c: SurfaceCondition): string {
		const range =
			c.min !== undefined && c.min === c.max
				? fmtNumber(c.min)
				: c.max === undefined
					? `≥ ${fmtNumber(c.min ?? 0)}`
					: c.min === undefined
						? `≤ ${fmtNumber(c.max)}`
						: `${fmtNumber(c.min)}–${fmtNumber(c.max)}`;
		return `${c.title} ${range} ${c.unit}`.trim();
	}
</script>

<section class="recipe inset">
	{#if showTitle}
		<h3 class="title">
			<img src={iconOf('recipe', recipe.name)} alt="" width="24" height="24" />
			<a href={href('recipe', recipe.name)}>{recipe.title}</a>
			{#if recipe.recycling}<span class="tag">Recycling</span>{/if}
		</h3>
	{/if}

	<div class="flow">
		<div class="slots">
			{#each recipe.ingredients as a (a.kind + a.name)}
				<Slot
					kind={a.kind}
					name={a.name}
					badge={amountBadge(a)}
					detail={amountDetail(a)}
					dark
					current={a.name === highlight}
				/>
			{:else}
				<span class="muted">Nothing</span>
			{/each}
		</div>
		<div class="arrow" aria-label="{fmtNumber(recipe.time)} seconds">
			<span class="time">{fmtNumber(recipe.time)} s</span>
			<span class="glyph" aria-hidden="true">➜</span>
		</div>
		<div class="slots">
			{#each recipe.products as a (a.kind + a.name)}
				<Slot
					kind={a.kind}
					name={a.name}
					badge={amountBadge(a)}
					detail={amountDetail(a)}
					dark
					current={a.name === highlight}
				/>
				{#if a.probability !== undefined}
					<span class="prob">{fmtNumber(a.probability * 100)}%</span>
				{/if}
			{/each}
		</div>
	</div>

	<dl class="meta">
		{#if crafters.length}
			<dt>Made in</dt>
			<dd class="row">
				{#each crafters as c (c.name)}
					{const content = $derived({
						title: c.title,
						detail: `Crafting speed ${fmtNumber(c.speed)} → ${fmtNumber(recipe.time / c.speed)} s`
					})}
					{#if c.item}
						<a class="mini" href={href('item', c.item)} aria-label={c.title} {@attach tip(content)}>
							<img src={iconUrl(c.icon)} alt="" width="28" height="28" loading="lazy" />
						</a>
					{:else}
						<span class="mini" role="img" aria-label={c.title} {@attach tip(content)}>
							<img src={iconUrl(c.icon)} alt="" width="28" height="28" loading="lazy" />
						</span>
					{/if}
				{/each}
			</dd>
		{/if}

		{#if !recipe.recycling}
			<dt>Unlocked by</dt>
			<dd class="row">
				{#if recipe.enabled}
					<span class="muted">Available from the start</span>
				{/if}
				{#each recipe.unlockedBy as t (t)}
					<a class="tech" href={href('tech', t)}>
						<img src={iconOf('tech', t)} alt="" width="24" height="24" loading="lazy" />
						{pedia.techs[t]?.title ?? t}
					</a>
				{/each}
				{#if !recipe.enabled && !recipe.unlockedBy.length}
					<span class="muted">Not unlocked by research</span>
				{/if}
			</dd>
		{/if}

		{#if recipe.surfaceConditions}
			<dt>Surface</dt>
			<dd>
				<div>{recipe.surfaceConditions.map(conditionText).join(', ')}</div>
				{#if recipe.allowedOn}
					<div class="row">
						{#each recipe.allowedOn as s (s)}
							{const surface = $derived(pedia.surfaces[s])}
							<span
								class="mini"
								role="img"
								aria-label={surface.title}
								{@attach tip({ title: surface.title })}
							>
								<img src={iconUrl(surface.icon)} alt="" width="24" height="24" loading="lazy" />
							</span>
						{/each}
					</div>
				{/if}
			</dd>
		{/if}

		{#if recipe.allowProductivity}
			<dt>Productivity</dt>
			<dd class="muted">Productivity modules allowed</dd>
		{/if}
	</dl>
</section>

<style>
	.recipe {
		display: grid;
		gap: 10px;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 1rem;
	}
	.tag {
		font-size: 0.75rem;
		color: var(--c-muted);
		border: 1px solid var(--c-edge-light);
		border-radius: 2px;
		padding: 0 6px;
	}
	.flow {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
	}
	.slots {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
	}
	.arrow {
		display: grid;
		justify-items: center;
		line-height: 1;
		min-width: 48px;
	}
	.time {
		font-size: 0.8rem;
		color: var(--c-muted);
	}
	.glyph {
		font-size: 1.4rem;
		color: var(--c-heading);
	}
	.prob {
		font-size: 0.75rem;
		color: var(--c-muted);
		margin-inline: -2px 4px;
	}
	.meta {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 6px 14px;
		margin: 0;
		align-items: center;
	}
	dt {
		color: var(--c-heading);
		font-size: 0.9rem;
	}
	dd {
		margin: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
	}
	.mini {
		display: inline-grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 2px;
		background: var(--c-inset-2);
		box-shadow: 0 0 0 1px var(--c-edge-dark);
	}
	a.mini:hover {
		background: var(--c-accent);
	}
	.tech {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 2px 8px 2px 2px;
		background: var(--c-inset-2);
		border-radius: 2px;
		box-shadow: 0 0 0 1px var(--c-edge-dark);
	}
</style>
