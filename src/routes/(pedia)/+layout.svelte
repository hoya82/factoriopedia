<script lang="ts">
	import { page } from '$app/state';
	import Browser from '#lib/components/Browser.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<div class="pedia">
	<Browser current={page.data.entry} />
	<div class="content">
		{@render children()}
	</div>
</div>

<style>
	.pedia {
		display: grid;
		grid-template-columns: 480px minmax(0, 1fr);
		gap: 16px;
		height: 100%;
		padding: 16px;
	}
	.pedia > :global(.browser) {
		max-height: calc(100dvh - 90px);
	}
	.content {
		min-height: 0;
		overflow-y: auto;
		padding: 2px 6px 24px 2px;
	}
	@media (width < 1000px) {
		.pedia {
			grid-template-columns: 1fr;
			height: auto;
		}
		.content {
			overflow: visible;
		}
	}
</style>
