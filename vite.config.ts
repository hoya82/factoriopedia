import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	build: {
		// The whole game dataset (src/lib/generated/pedia.json, ~750 kB, ~85 kB gzipped) is one
		// shared chunk on purpose: every page needs it and it is cached after the first load.
		chunkSizeWarningLimit: 1000
	},
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// 404.html is served by Cloudflare for unknown paths (see cloudflare.config.ts).
			adapter: adapter({ fallback: '404.html' })
		})
	]
});
