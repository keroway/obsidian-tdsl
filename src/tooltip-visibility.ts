/**
 * Visibility rule for the item tooltip shared by one preview wrapper. The
 * tooltip can be opened by pointer hover and by keyboard focus at the same
 * time, on different items. It stays open while either source is active, so
 * leaving one never closes a tooltip the other still owns; the pointer wins
 * while both are active, and the focused item is restored once it leaves.
 * `dismiss()` (Escape) closes it until the next hover/focus event
 * (WCAG 1.4.13 Dismissible).
 *
 * The tooltip body is also a pointer owner (WCAG 1.4.13 Hoverable): leaving
 * the item starts a short grace period that the pointer entering the tooltip
 * (`setTooltipHover`) or another item cancels, so the text can be reached and
 * read without it vanishing across the gap (#364).
 */
export interface TooltipTarget<T> {
	item: T;
	source: "pointer" | "focus";
}

export interface TooltipVisibility<T> {
	setPointer(item: T, active: boolean): void;
	setFocus(item: T, active: boolean): void;
	/** The pointer is over the tooltip body, which keeps its item's pointer ownership. */
	setTooltipHover(active: boolean): void;
	dismiss(): void;
}

export interface TooltipVisibilityOptions {
	/** Delay before a pointer leave takes effect. 0 (default) releases at once. */
	graceMs?: number;
	setTimer?: (fn: () => void, ms: number) => unknown;
	clearTimer?: (handle: unknown) => void;
}

/**
 * Top of the tooltip: `below` the anchor, or ending at `above` when it would be
 * cut off at `visibleBottom` (the fullscreen preview does not scroll, #670).
 */
export function tooltipTop(
	above: number,
	below: number,
	height: number,
	visibleBottom: number,
): number {
	if (below + height <= visibleBottom) return below;
	return Math.max(0, above - height);
}

/** Places the tooltip `dx` right of and `gap` below (or above) `anchor`. */
export function placeTooltip(
	tooltip: HTMLElement,
	wrapper: HTMLElement,
	anchor: { left: number; top: number; bottom: number },
	dx: number,
	gap: number,
): void {
	const rect = wrapper.getBoundingClientRect();
	const y = wrapper.scrollTop - rect.top;
	// Only the fullscreen preview clips; the inline one scrolls.
	const clips = wrapper.classList.contains("tdsl-fullscreen-preview");
	const visibleBottom = clips
		? wrapper.scrollTop + wrapper.clientHeight
		: Number.POSITIVE_INFINITY;
	let left = anchor.left - rect.left + wrapper.scrollLeft + dx;
	if (clips) {
		const maxLeft =
			wrapper.scrollLeft + wrapper.clientWidth - tooltip.offsetWidth;
		left = Math.max(wrapper.scrollLeft, Math.min(left, maxLeft));
	}
	tooltip.style.left = `${left}px`;
	tooltip.style.top = `${tooltipTop(
		anchor.top + y - gap,
		anchor.bottom + y + gap,
		tooltip.offsetHeight,
		visibleBottom,
	)}px`;
}

export function createTooltipVisibility<T>(
	onChange: (target: TooltipTarget<T> | null) => void,
	options: TooltipVisibilityOptions = {},
): TooltipVisibility<T> {
	const graceMs = options.graceMs ?? 0;
	const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
	const clearTimer =
		options.clearTimer ??
		((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
	let pointer: T | null = null;
	let focus: T | null = null;
	let pending: unknown = null;
	// Escape closed the focused item's tooltip; it stays closed until a new focus (#571).
	let focusDismissed = false;
	const update = () => {
		if (pointer !== null) onChange({ item: pointer, source: "pointer" });
		else if (focus !== null && !focusDismissed)
			onChange({ item: focus, source: "focus" });
		else onChange(null);
	};
	const cancelRelease = () => {
		if (pending === null) return;
		clearTimer(pending);
		pending = null;
	};
	const releasePointer = (item: T) => {
		cancelRelease();
		const release = () => {
			pending = null;
			if (pointer !== item) return;
			pointer = null;
			update();
		};
		if (graceMs > 0) pending = setTimer(release, graceMs);
		else release();
	};
	return {
		setPointer(item, active) {
			if (active) {
				cancelRelease();
				pointer = item;
			} else if (pointer === item) {
				releasePointer(item);
				return;
			} else return;
			update();
		},
		setFocus(item, active) {
			if (active) {
				focus = item;
				focusDismissed = false;
			} else if (focus === item) {
				focus = null;
				focusDismissed = false;
			} else return;
			update();
		},
		setTooltipHover(active) {
			if (active) {
				cancelRelease();
				// A focus-only tooltip is handed to the pointer so it survives blur (#372).
				if (pointer === null && focus !== null) pointer = focus;
			} else if (pointer !== null) releasePointer(pointer);
		},
		dismiss() {
			cancelRelease();
			pointer = null;
			focusDismissed = focus !== null;
			onChange(null);
		},
	};
}
