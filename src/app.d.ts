// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { GroupEntry } from '#lib/types.js';

declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		interface PageData {
			/** Entry shown by the page, highlighted in the Factoriopedia browser. */
			entry?: GroupEntry;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
