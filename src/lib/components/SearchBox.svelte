<script lang="ts">
	import { goto } from '$app/navigation';
	import { href, iconOf, searchEntries } from '#lib/data.js';
	import type { SearchEntry } from '#lib/types.js';

	const KIND_LABEL: Record<SearchEntry['kind'], string> = {
		item: 'Item',
		fluid: 'Fluid',
		recipe: 'Recipe',
		tech: 'Technology'
	};

	const id = $props.id();
	let input = $state<HTMLInputElement>();
	let query = $state('');
	let open = $state(false);
	let active = $state(0);

	let results = $derived(searchEntries(query, 14));
	let expanded = $derived(open && results.length > 0);

	function choose(entry: SearchEntry | undefined) {
		if (!entry) return;
		open = false;
		query = '';
		input?.blur();
		goto(href(entry.kind, entry.name));
	}

	function onkeydown(e: KeyboardEvent) {
		switch (e.key) {
			case 'ArrowDown':
				e.preventDefault();
				open = true;
				active = results.length ? (active + 1) % results.length : 0;
				break;
			case 'ArrowUp':
				e.preventDefault();
				open = true;
				active = results.length ? (active - 1 + results.length) % results.length : 0;
				break;
			case 'Enter':
				if (expanded) {
					e.preventDefault();
					choose(results[active]);
				}
				break;
			case 'Escape':
				if (expanded) open = false;
				else query = '';
				break;
		}
	}

	/** "/" focuses the search box from anywhere, unless the user is typing. */
	function onWindowKeydown(e: KeyboardEvent) {
		if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
		const t = e.target as HTMLElement | null;
		if (t?.closest('input, textarea, [contenteditable="true"]')) return;
		e.preventDefault();
		input?.focus();
	}

	/** Splits a title around the first query token, for highlighting. */
	function parts(title: string): [string, string, string] {
		const token = query.trim().toLowerCase().split(/\s+/)[0] ?? '';
		const i = token ? title.toLowerCase().indexOf(token) : -1;
		if (i < 0) return [title, '', ''];
		return [title.slice(0, i), title.slice(i, i + token.length), title.slice(i + token.length)];
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<div class="search">
	<label class="sr-only" for="{id}-input">Search</label>
	<input
		id="{id}-input"
		bind:this={input}
		bind:value={query}
		type="search"
		role="combobox"
		aria-autocomplete="list"
		aria-expanded={expanded}
		aria-controls="{id}-list"
		aria-activedescendant={expanded ? `${id}-opt-${active}` : undefined}
		autocomplete="off"
		spellcheck="false"
		placeholder="Search items, recipes, technologies…"
		oninput={() => {
			open = true;
			active = 0;
		}}
		onfocus={() => (open = true)}
		onblur={() => (open = false)}
		{onkeydown}
	/>
	<kbd aria-hidden="true">/</kbd>

	<!-- Options are operated from the input (aria-activedescendant); pointer handlers are supplementary. -->
	<ul id="{id}-list" role="listbox" aria-label="Search results" hidden={!expanded}>
		{#each results as r, i (r.kind + r.name)}
			{const [before, match, after] = $derived(parts(r.title))}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<li
				id="{id}-opt-{i}"
				role="option"
				aria-selected={i === active}
				onpointerdown={(e) => e.preventDefault()}
				onpointermove={() => (active = i)}
				onclick={() => choose(r)}
			>
				<img src={iconOf(r.kind, r.name)} alt="" width="28" height="28" />
				<span class="name">{before}<mark>{match}</mark>{after}</span>
				<span class="kind">{KIND_LABEL[r.kind]}</span>
			</li>
		{/each}
	</ul>
</div>

<style>
	.search {
		position: relative;
		width: min(100%, 440px);
	}
	input {
		width: 100%;
		font: inherit;
		color: var(--c-text);
		background: var(--c-inset-2);
		border: 0;
		border-radius: 2px;
		box-shadow: var(--shadow-inset);
		padding: 6px 34px 6px 10px;
	}
	input:focus-visible {
		outline: 2px solid var(--c-accent);
	}
	input::placeholder {
		color: #7d7a7a;
	}
	kbd {
		position: absolute;
		right: 8px;
		top: 50%;
		translate: 0 -50%;
		font: inherit;
		font-size: 0.8rem;
		color: var(--c-muted);
		border: 1px solid var(--c-edge-light);
		border-radius: 3px;
		padding: 0 6px;
		pointer-events: none;
	}
	ul {
		position: absolute;
		z-index: 50;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		margin: 0;
		padding: 4px;
		list-style: none;
		max-height: min(70vh, 560px);
		overflow-y: auto;
		background: var(--c-frame);
		box-shadow: var(--shadow-frame);
		border-radius: 3px;
	}
	ul[hidden] {
		display: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 3px 8px 3px 4px;
		border-radius: 2px;
		cursor: pointer;
	}
	li[aria-selected='true'] {
		background: linear-gradient(90deg, rgb(246 160 26 / 0.85), rgb(246 160 26 / 0.35));
		color: #111;
	}
	li[aria-selected='true'] .kind {
		color: #2a1a00;
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	mark {
		background: none;
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.kind {
		font-size: 0.75rem;
		color: var(--c-muted);
	}
</style>
