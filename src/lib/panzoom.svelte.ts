import { filter, fromEvent, map, merge, Subscription, switchMap, takeUntil, tap } from 'rxjs';
import type { Attachment } from 'svelte/attachments';

const DRAG_THRESHOLD = 4;

/**
 * Pan & zoom state for a large surface drawn inside a viewport element.
 * The surface is transformed with `translate(x, y) scale(k)` (origin 0 0).
 *
 * Gestures (RxJS): left-button / touch drag pans (after a small threshold, so clicks
 * on children still work), two pointers pinch-zoom, the wheel zooms around the cursor.
 */
export class PanZoom {
	x = $state(0);
	y = $state(0);
	k = $state(1);
	/** Viewport size in CSS pixels, kept up to date by the owner. */
	vw = $state(0);
	vh = $state(0);
	dragging = $state(false);
	/** True while a programmatic move should animate (CSS transition). */
	animate = $state(false);

	minK = 0.08;
	maxK = 2.5;

	#animTimer: ReturnType<typeof setTimeout> | undefined;

	get transform(): string {
		return `translate(${this.x}px, ${this.y}px) scale(${this.k})`;
	}

	#clampK(k: number): number {
		return Math.min(this.maxK, Math.max(this.minK, k));
	}

	#settle(animate: boolean) {
		clearTimeout(this.#animTimer);
		this.animate = animate;
		if (animate) this.#animTimer = setTimeout(() => (this.animate = false), 320);
	}

	panBy(dx: number, dy: number) {
		this.#settle(false);
		this.x += dx;
		this.y += dy;
	}

	/** Zoom by `factor` keeping the viewport point (px, py) fixed. */
	zoomAt(px: number, py: number, factor: number, animate = false) {
		const k = this.#clampK(this.k * factor);
		const f = k / this.k;
		this.#settle(animate);
		this.x = px - (px - this.x) * f;
		this.y = py - (py - this.y) * f;
		this.k = k;
	}

	zoomBy(factor: number) {
		this.zoomAt(this.vw / 2, this.vh / 2, factor, true);
	}

	/** Center the surface point (sx, sy) in the viewport. */
	centerOn(sx: number, sy: number, k = this.k, animate = true) {
		this.#settle(animate);
		this.k = this.#clampK(k);
		this.x = this.vw / 2 - sx * this.k;
		this.y = this.vh / 2 - sy * this.k;
	}

	/** Fit a surface rectangle into the viewport. */
	fit(sx: number, sy: number, w: number, h: number, padding = 24, animate = true) {
		const k = Math.min((this.vw - padding * 2) / w, (this.vh - padding * 2) / h);
		this.centerOn(sx + w / 2, sy + h / 2, k, animate);
	}

	/** Whether a surface rectangle is entirely inside the viewport. */
	isVisible(sx: number, sy: number, w: number, h: number): boolean {
		const left = sx * this.k + this.x;
		const top = sy * this.k + this.y;
		return left >= 0 && top >= 0 && left + w * this.k <= this.vw && top + h * this.k <= this.vh;
	}

	/** Attachment for the viewport element. */
	attach: Attachment<HTMLElement> = (el) => {
		const subs = new Subscription();
		const pointers = new Map<number, { x: number; y: number }>();
		let suppressClick = false;

		const down$ = fromEvent<PointerEvent>(el, 'pointerdown');
		const move$ = fromEvent<PointerEvent>(window, 'pointermove');
		const up$ = merge(
			fromEvent<PointerEvent>(window, 'pointerup'),
			fromEvent<PointerEvent>(window, 'pointercancel')
		);

		const local = (e: { clientX: number; clientY: number }) => {
			const r = el.getBoundingClientRect();
			return { x: e.clientX - r.left, y: e.clientY - r.top };
		};

		// Track active pointers (for pinch).
		subs.add(
			down$.subscribe((e) => {
				if (e.pointerType === 'mouse' && e.button !== 0) return;
				pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			})
		);
		subs.add(up$.subscribe((e) => pointers.delete(e.pointerId)));

		// Pinch zoom with two pointers.
		subs.add(
			move$.pipe(filter((e) => pointers.has(e.pointerId) && pointers.size === 2)).subscribe((e) => {
				const [a0, b0] = [...pointers.values()];
				const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y);
				const m0 = local({ clientX: (a0.x + b0.x) / 2, clientY: (a0.y + b0.y) / 2 });
				pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
				const [a1, b1] = [...pointers.values()];
				const d1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
				const m1 = local({ clientX: (a1.x + b1.x) / 2, clientY: (a1.y + b1.y) / 2 });
				if (d0 > 0) this.zoomAt(m1.x, m1.y, d1 / d0);
				this.panBy(m1.x - m0.x, m1.y - m0.y);
				suppressClick = true;
			})
		);

		// Single pointer drag to pan.
		subs.add(
			down$
				.pipe(
					filter((e) => !(e.pointerType === 'mouse' && e.button !== 0)),
					switchMap((start) => {
						let moved = false;
						let last = { x: start.clientX, y: start.clientY };
						return move$.pipe(
							filter((e) => e.pointerId === start.pointerId && pointers.size === 1),
							tap((e) => {
								if (moved) return;
								const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
								if (dist < DRAG_THRESHOLD) return;
								moved = true;
								this.dragging = true;
								el.setPointerCapture(start.pointerId);
							}),
							filter(() => moved),
							map((e) => {
								const d = { dx: e.clientX - last.x, dy: e.clientY - last.y };
								last = { x: e.clientX, y: e.clientY };
								return d;
							}),
							takeUntil(
								up$.pipe(
									filter((e) => e.pointerId === start.pointerId),
									tap(() => {
										if (moved) suppressClick = true;
										this.dragging = false;
									})
								)
							)
						);
					})
				)
				.subscribe(({ dx, dy }) => this.panBy(dx, dy))
		);

		// A drag or pinch must not end in a click on whatever is under the pointer.
		subs.add(
			fromEvent<MouseEvent>(el, 'click', { capture: true }).subscribe((e) => {
				if (!suppressClick) return;
				suppressClick = false;
				e.stopPropagation();
				e.preventDefault();
			})
		);
		subs.add(down$.subscribe(() => (suppressClick = false)));

		// Wheel zooms around the cursor.
		subs.add(
			fromEvent<WheelEvent>(el, 'wheel', { passive: false }).subscribe((e) => {
				e.preventDefault();
				const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
				const p = local(e);
				this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * unit * 0.0015));
			})
		);

		return () => subs.unsubscribe();
	};
}
