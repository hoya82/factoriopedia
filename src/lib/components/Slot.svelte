<script lang="ts">
	import { href, iconOf, titleOf, type RefKind } from '#lib/data.js';
	import { tip } from '#lib/tooltip.svelte.js';

	interface Props {
		kind: RefKind;
		name: string;
		/** Number shown in the bottom-right corner. */
		badge?: string;
		/** Extra tooltip line (amount details, probability...). */
		detail?: string;
		size?: 'sm' | 'md' | 'lg';
		/** Highlight as the current entry. */
		current?: boolean;
		/** Render without a link. */
		plain?: boolean;
		/** Dark (recessed) slot instead of the light inventory slot. */
		dark?: boolean;
	}

	let {
		kind,
		name,
		badge,
		detail,
		size = 'md',
		current = false,
		plain = false,
		dark = false
	}: Props = $props();

	let title = $derived(titleOf(kind, name));
	let label = $derived(badge ? `${title} × ${badge}` : title);
	let content = $derived({ title, detail });
</script>

{#if plain}
	<span
		class={['slot', size, { current, dark }]}
		role="img"
		aria-label={label}
		{@attach tip(() => content)}
	>
		<img src={iconOf(kind, name)} alt="" loading="lazy" decoding="async" />
		{#if badge}<span class="badge" aria-hidden="true">{badge}</span>{/if}
	</span>
{:else}
	<a
		class={['slot', size, { current, dark }]}
		href={href(kind, name)}
		aria-label={label}
		aria-current={current ? 'page' : undefined}
		{@attach tip(() => content)}
	>
		<img src={iconOf(kind, name)} alt="" loading="lazy" decoding="async" />
		{#if badge}<span class="badge" aria-hidden="true">{badge}</span>{/if}
	</a>
{/if}

<style>
	.slot {
		--size: 40px;
		--icon: 32px;
		position: relative;
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--size);
		height: var(--size);
		background: linear-gradient(var(--c-slot-hi), var(--c-slot) 30%, var(--c-slot-lo));
		box-shadow:
			0 0 0 1px var(--c-edge-dark),
			inset 0 1px 0 rgb(255 255 255 / 0.25);
		border-radius: 2px;
		text-decoration: none;
	}
	.slot.dark {
		background: var(--c-inset-2);
		box-shadow:
			0 0 0 1px var(--c-edge-dark),
			inset 0 2px 4px rgb(0 0 0 / 0.6);
	}
	.slot.sm {
		--size: 32px;
		--icon: 26px;
	}
	.slot.lg {
		--size: 72px;
		--icon: 64px;
	}
	a.slot:hover,
	a.slot:focus-visible {
		background: linear-gradient(#ffd18a, var(--c-accent) 40%, #c97c0c);
		text-decoration: none;
	}
	.slot.current {
		background: linear-gradient(#ffd18a, var(--c-accent) 40%, #c97c0c);
		box-shadow:
			0 0 0 1px var(--c-edge-dark),
			0 0 0 3px rgb(246 160 26 / 0.5);
	}
	img {
		width: var(--icon);
		height: var(--icon);
		pointer-events: none;
	}
	.badge {
		position: absolute;
		right: 2px;
		bottom: -1px;
		font-size: 13px;
		font-weight: 700;
		line-height: 1.1;
		color: #fff;
		text-shadow:
			1px 1px 0 #000,
			-1px 1px 0 #000,
			1px -1px 0 #000,
			-1px -1px 0 #000;
		pointer-events: none;
	}
	.slot.sm .badge {
		font-size: 11px;
	}
</style>
