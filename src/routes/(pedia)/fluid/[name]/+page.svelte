<script lang="ts">
	import ItemView from '#lib/components/ItemView.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.item.title} · Factoriopedia</title>
</svelte:head>

<ItemView item={data.item} />
