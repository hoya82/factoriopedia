import { defineConfig } from 'cf/config';

/**
 * Cloudflare deployment: an assets-only Worker that serves the prerendered site in build/.
 * Deploy with `bun run deploy` (vite build, then `cf deploy build`). The cf CLI runs on
 * Node.js; it cannot load this file under Bun.
 */
export default defineConfig({
	worker: {
		name: 'factoriopedia',
		compatibilityDate: '2026-12-01',
		domains: ['factoriopedia.mirma.cc'],
		assets: {
			// /item/iron-plate serves build/item/iron-plate.html.
			htmlHandling: 'auto-trailing-slash',
			// Unknown paths get build/404.html (adapter-static fallback), which renders
			// SvelteKit's error page.
			notFoundHandling: '404-page'
		}
	}
});
