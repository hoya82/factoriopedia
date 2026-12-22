<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { iconUrl, pedia } from '#lib/data.js';
	import SearchBox from '#lib/components/SearchBox.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	let onTech = $derived(page.route.id === '/tech');
</script>

<div class="app">
	<header class="topbar">
		<a class="brand" href={resolve('/(pedia)')}>
			<img src={iconUrl('icons/item/assembling-machine-2.webp')} alt="" width="28" height="28" />
			Factoriopedia
		</a>
		<nav aria-label="Sections">
			<a href={resolve('/(pedia)')} aria-current={!onTech ? 'page' : undefined}>
				Items &amp; recipes
			</a>
			<a href={resolve('/tech')} aria-current={onTech ? 'page' : undefined}>Technologies</a>
		</nav>
		<SearchBox />
		<span class="version muted">Factorio {pedia.version} · Space Age</span>
	</header>
	<main>
		{@render children()}
	</main>
</div>

<Tooltip />

<style>
	.app {
		display: grid;
		grid-template-rows: auto 1fr;
		height: 100dvh;
	}
	.topbar {
		display: flex;
		align-items: center;
		gap: 20px;
		padding: 8px 16px;
		background: linear-gradient(#3a393a, #2b2a2b);
		box-shadow:
			0 1px 0 var(--c-edge-dark),
			0 2px 8px rgb(0 0 0 / 0.5);
		z-index: 10;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 8px;
		font-weight: 700;
		font-size: 1.25rem;
		color: var(--c-heading);
	}
	.brand:hover {
		text-decoration: none;
	}
	nav {
		display: flex;
		gap: 4px;
	}
	nav a {
		color: var(--c-text);
		padding: 4px 12px;
		border-radius: 3px;
	}
	nav a:hover {
		background: rgb(255 255 255 / 0.08);
		text-decoration: none;
	}
	nav a[aria-current='page'] {
		color: #1b1b1b;
		background: linear-gradient(#ffd18a, var(--c-accent));
	}
	.version {
		margin-left: auto;
		font-size: 0.85rem;
		white-space: nowrap;
	}
	main {
		min-height: 0;
	}
	@media (width < 900px) {
		.topbar {
			flex-wrap: wrap;
			gap: 8px 16px;
		}
		.version {
			display: none;
		}
	}
</style>
