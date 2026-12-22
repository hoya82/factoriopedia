import type { Attachment } from 'svelte/attachments';

export interface TipContent {
	title: string;
	detail?: string;
}

/**
 * One shared tooltip for the whole app (the grids hold hundreds of icon slots, so a
 * popover per slot would be wasteful). The text always repeats the trigger's
 * accessible name/description, so the tooltip itself is hidden from assistive tech.
 *
 * WCAG 1.4.13: dismissible with Escape (see Tooltip.svelte), hoverable (moving the
 * pointer onto the tooltip keeps it open), persistent while hovered/focused.
 */
class TooltipState {
	content = $state<TipContent | null>(null);
	rect = $state<DOMRect | null>(null);
	anchor: Element | null = null;
	#hideTimer: ReturnType<typeof setTimeout> | undefined;

	show(anchor: Element, content: TipContent) {
		clearTimeout(this.#hideTimer);
		this.anchor = anchor;
		this.content = content;
		this.rect = anchor.getBoundingClientRect();
	}

	hideSoon() {
		clearTimeout(this.#hideTimer);
		this.#hideTimer = setTimeout(() => this.hide(), 120);
	}

	keep() {
		clearTimeout(this.#hideTimer);
	}

	hide() {
		clearTimeout(this.#hideTimer);
		this.anchor = null;
		this.content = null;
		this.rect = null;
	}
}

export const tooltip = new TooltipState();

/** Attach a tooltip to an element: shown on hover and keyboard focus. */
export function tip(content: TipContent | (() => TipContent)): Attachment<HTMLElement> {
	return (el) => {
		const get = () => (typeof content === 'function' ? content() : content);
		const show = () => tooltip.show(el, get());
		const hide = () => tooltip.hideSoon();
		const hideNow = () => tooltip.hide();
		el.addEventListener('pointerenter', show);
		el.addEventListener('pointerleave', hide);
		el.addEventListener('focus', show);
		el.addEventListener('blur', hide);
		el.addEventListener('click', hideNow);
		return () => {
			el.removeEventListener('pointerenter', show);
			el.removeEventListener('pointerleave', hide);
			el.removeEventListener('focus', show);
			el.removeEventListener('blur', hide);
			el.removeEventListener('click', hideNow);
			if (tooltip.anchor === el) tooltip.hide();
		};
	};
}
