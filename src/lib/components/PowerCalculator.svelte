<script lang="ts">
	import { fmtNumber, fmtStat, iconOf, iconUrl, pedia, titleOf } from '#lib/data.js';
	import { blockMultiplier, computePlant } from '#lib/power.js';
	import type { PowerPlant } from '#lib/types.js';
	import Slot from './Slot.svelte';

	let { plant }: { plant: PowerPlant } = $props();

	const uid = $props.id();
	/** Largest count the inputs take. */
	const MAX = 100;

	let quality = $state(0);
	let sourceIndex = $state(0);
	/** Sources with a neighbour bonus: a lone one (the exception) instead of a 2 × N block. */
	let single = $state(false);
	let rows = $state<number | null>(2);
	/** Sources without a neighbour bonus. */
	let count = $state<number | null>(1);

	let source = $derived(plant.sources[sourceIndex] ?? plant.sources[0]);
	let paired = $derived(source.neighbourBonus > 0);
	let n = $derived(whole(rows));
	let layout = $derived(
		!paired
			? { count: whole(count), multiplier: whole(count) }
			: single
				? { count: 1, multiplier: 1 }
				: { count: 2 * n, multiplier: blockMultiplier(n, source.neighbourBonus) }
	);
	let result = $derived(computePlant(plant, source, quality, layout.count, layout.multiplier));
	let chain = $derived([
		...(plant.converter
			? [{ item: plant.converter.item, amount: machines(result.converters!) }]
			: []),
		{ item: plant.generator, amount: machines(result.generators) }
	]);

	/** An input's value as a count from 1 to MAX (empty or invalid input counts as 1). */
	function whole(v: number | null): number {
		return Math.min(MAX, Math.max(1, Math.floor(v ?? 1) || 1));
	}

	/** "82.47 → 83" when the machines needed are fractional, "48" when they are not. */
	function machines(x: number): string {
		const r = Math.round(x);
		return Math.abs(x - r) < 1e-6 ? fmtNumber(r) : `${fmtNumber(x)} → ${fmtNumber(Math.ceil(x))}`;
	}

	const watts = (v: number) => fmtStat('power', v);
</script>

<div class="calc inset">
	<div class="controls">
		<fieldset>
			<legend class="label">Quality</legend>
			<div class="options">
				{#each pedia.qualities as q, i (q.name)}
					<label style:--q={q.color}>
						<input
							class="sr-only"
							type="radio"
							name="{uid}-quality"
							value={i}
							bind:group={quality}
						/>
						<span class="chip">
							<img src={iconUrl(`icons/quality/${q.name}.webp`)} alt="" width="20" height="20" />
							{q.title}
						</span>
					</label>
				{/each}
			</div>
		</fieldset>

		{#if plant.sources.length > 1}
			<fieldset>
				<legend class="label">Source</legend>
				<div class="options">
					{#each plant.sources as s, i (s.item)}
						<label>
							<input
								class="sr-only"
								type="radio"
								name="{uid}-source"
								value={i}
								bind:group={sourceIndex}
							/>
							<span class="chip">
								<img src={iconOf('item', s.item)} alt="" width="20" height="20" />
								{titleOf('item', s.item)}
							</span>
						</label>
					{/each}
				</div>
			</fieldset>
		{/if}

		<fieldset>
			<legend class="label">{titleOf('item', source.item)}</legend>
			<div class="options">
				{#if paired}
					<label>
						<input
							class="sr-only"
							type="radio"
							name="{uid}-layout"
							value={true}
							bind:group={single}
						/>
						<span class="chip">Single</span>
					</label>
					<label>
						<input
							class="sr-only"
							type="radio"
							name="{uid}-layout"
							value={false}
							bind:group={single}
						/>
						<span class="chip">2 × N</span>
					</label>
					<span class="field">
						<label for="{uid}-rows">N</label>
						<input
							id="{uid}-rows"
							name="{uid}-rows"
							type="number"
							min="1"
							max={MAX}
							bind:value={rows}
							disabled={single}
						/>
					</span>
				{:else}
					<span class="field">
						<label for="{uid}-count">Count</label>
						<input
							id="{uid}-count"
							name="{uid}-count"
							type="number"
							min="1"
							max={MAX}
							bind:value={count}
						/>
					</span>
				{/if}
			</div>
		</fieldset>
	</div>

	<table class="result">
		<tbody>
			<tr>
				<th scope="row">
					<Slot kind="item" name={source.item} size="sm" />
					{titleOf('item', source.item)}
				</th>
				<td class="amount">
					{fmtNumber(layout.count)}{paired && !single ? ` (2 × ${n})` : ''}
				</td>
				<td>
					{watts(result.energy)}
					{#if layout.multiplier !== layout.count}
						<span class="muted">
							= {fmtNumber(layout.multiplier)} × {watts(source.output[quality])} with neighbour bonus
						</span>
					{/if}
				</td>
			</tr>
			{#each chain as row (row.item)}
				<tr>
					<th scope="row">
						<Slot kind="item" name={row.item} size="sm" />
						{titleOf('item', row.item)}
					</th>
					<td class="amount">{row.amount}</td>
					<td></td>
				</tr>
			{/each}
		</tbody>
	</table>

	<dl class="totals">
		<dt>Power output</dt>
		<dd>{watts(result.power)}</dd>
		{#if result.electricity}
			<dt>Power input</dt>
			<dd>{watts(result.electricity)}</dd>
			<dt>Net power</dt>
			<dd>{watts(result.power - result.electricity)}</dd>
		{/if}
		<dt>Fuel</dt>
		<dd class="fuel">
			{#if source.fuelItem && result.fuelPerMinute !== undefined}
				<Slot kind="item" name={source.fuelItem.name} size="sm" />
				{fmtStat('perMinute', result.fuelPerMinute)}
				<span class="muted">({watts(result.fuel)})</span>
			{:else}
				{watts(result.fuel)}
			{/if}
		</dd>
	</dl>
</div>

<style>
	.calc {
		display: grid;
		gap: 12px;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 28px;
	}
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}
	legend {
		padding: 0;
		margin-bottom: 4px;
	}
	.options {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 32px;
		padding: 2px 10px;
		background: var(--c-inset-2);
		box-shadow: 0 0 0 1px var(--c-edge-dark);
		border-bottom: 3px solid var(--q, transparent);
		border-radius: 3px;
		cursor: pointer;
		user-select: none;
	}
	label:hover .chip {
		background: var(--c-frame-hi);
	}
	input:checked + .chip {
		color: #1b1b1b;
		background: linear-gradient(#ffc35c, #e38f12);
	}
	input:focus-visible + .chip {
		outline: 2px solid var(--c-accent-hi);
		outline-offset: 2px;
	}
	.field {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-left: 6px;
	}
	input[type='number'] {
		width: 5em;
		font: inherit;
		font-size: max(1rem, 1em);
		color: var(--c-text);
		background: var(--c-inset-2);
		border: 1px solid var(--c-edge-light);
		border-radius: 3px;
		padding: 3px 6px;
	}
	input[type='number']:disabled {
		opacity: 0.5;
	}
	@media (pointer: coarse) {
		.chip,
		input[type='number'] {
			min-height: 48px;
		}
	}
	.result {
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}
	.result th,
	.result td {
		padding: 3px 10px 3px 0;
		text-align: left;
		vertical-align: middle;
	}
	.result th {
		display: flex;
		align-items: center;
		gap: 8px;
		font-weight: 600;
		color: var(--c-heading);
	}
	.amount {
		white-space: nowrap;
		font-weight: 600;
	}
	.totals {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 4px 18px;
		margin: 0;
		align-items: center;
	}
	.totals dt {
		color: var(--c-heading);
	}
	.totals dd {
		margin: 0;
	}
	.fuel {
		display: flex;
		align-items: center;
		gap: 6px;
	}
</style>
