<script lang="ts">
	import { fmtStat, iconUrl, pedia } from '#lib/data.js';
	import type { QualityStat } from '#lib/types.js';

	let { stats }: { stats: QualityStat[] } = $props();

	const uniform = (s: QualityStat) => s.values.every((v) => v === s.values[0]);
</script>

<div class="wrap inset">
	<table>
		<thead>
			<tr>
				<th scope="col"><span class="sr-only">Stat</span></th>
				{#each pedia.qualities as q (q.name)}
					<th scope="col" style:--q={q.color}>
						<img src={iconUrl(`icons/quality/${q.name}.webp`)} alt="" width="20" height="20" />
						{q.title}
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each stats as s (s.key)}
				<tr>
					<th scope="row">{s.label}</th>
					{#if uniform(s)}
						<td colspan={s.values.length}>
							{fmtStat(s.format, s.values[0])}
							<span class="muted">all qualities</span>
						</td>
					{:else}
						{#each pedia.qualities as q, i (q.name)}
							<td>{fmtStat(s.format, s.values[i])}</td>
						{/each}
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.wrap {
		overflow-x: auto;
		padding: 4px 8px;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}
	th,
	td {
		padding: 5px 10px;
		text-align: left;
		white-space: nowrap;
	}
	thead th {
		font-weight: 600;
		border-bottom: 3px solid var(--q, transparent);
	}
	thead img {
		vertical-align: -4px;
		margin-right: 2px;
	}
	tbody th {
		color: var(--c-heading);
		font-weight: 600;
		/* Long labels (steam notes) wrap rather than push the values out of view. */
		white-space: normal;
		min-width: 10em;
	}
	tbody tr + tr {
		border-top: 1px solid rgb(255 255 255 / 0.06);
	}
	.muted {
		margin-left: 8px;
		font-size: 0.85em;
	}
</style>
