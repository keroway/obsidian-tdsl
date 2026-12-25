/** A parsed SVG `viewBox`: `min-x min-y width height`. */
export interface ViewBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** A `DOMRect`-shaped screen rectangle (left/top/width/height in pixels). */
export interface Rect {
	left: number;
	top: number;
	width: number;
	height: number;
}

const MIN_SCALE = 1;
const MAX_SCALE = 8;

/** Parses an SVG `viewBox` attribute value into its four numeric components. */
export function parseViewBox(raw: string): ViewBox | null {
	const parts = raw.trim().split(/\s+/).map(Number);
	if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
	const [x, y, width, height] = parts;
	if (width <= 0 || height <= 0) return null;
	return { x, y, width, height };
}

/** Serializes a `ViewBox` back into the attribute string format. */
export function formatViewBox(box: ViewBox): string {
	return `${box.x} ${box.y} ${box.width} ${box.height}`;
}

/**
 * Zooms `current` around a fixed point (in viewBox coordinates), scaled relative
 * to `original` (the viewBox the diagram was first rendered with).
 *
 * `factor` > 1 zooms in, < 1 zooms out. The resulting zoom level (original.width
 * / next.width) is clamped to [MIN_SCALE, MAX_SCALE] so the diagram can never be
 * panned/zoomed out past its natural size, nor zoomed in indefinitely.
 */
export function zoomViewBox(
	current: ViewBox,
	original: ViewBox,
	factor: number,
	focus: { x: number; y: number },
): ViewBox {
	const currentScale = original.width / current.width;
	const nextScale = Math.min(
		MAX_SCALE,
		Math.max(MIN_SCALE, currentScale * factor),
	);
	if (nextScale === currentScale) return current;

	const width = original.width / nextScale;
	const height = original.height / nextScale;

	// Keep the point under the cursor stationary: it sits at the same relative
	// offset within the viewBox before and after the resize.
	const ratioX = (focus.x - current.x) / current.width;
	const ratioY = (focus.y - current.y) / current.height;
	const x = focus.x - ratioX * width;
	const y = focus.y - ratioY * height;

	return clampViewBox({ x, y, width, height }, original);
}

/**
 * Pans `current` by a delta given in screen pixels, converting it into viewBox
 * units via `current.width / elementWidthPx` (and the height equivalent).
 */
export function panViewBox(
	current: ViewBox,
	original: ViewBox,
	deltaPx: { x: number; y: number },
	elementSizePx: { width: number; height: number },
): ViewBox {
	if (elementSizePx.width <= 0 || elementSizePx.height <= 0) return current;
	const x = current.x - (deltaPx.x / elementSizePx.width) * current.width;
	const y = current.y - (deltaPx.y / elementSizePx.height) * current.height;
	return clampViewBox(
		{ x, y, width: current.width, height: current.height },
		original,
	);
}

/**
 * Computes the actual rendered diagram rectangle within an SVG element's
 * bounding client rect, accounting for `xMidYMid meet` letterboxing
 * (the SVG default `preserveAspectRatio`) when the element's rect aspect
 * ratio differs from the `viewBox`'s — e.g. Fullscreen stretches the SVG to
 * `width: 100%; height: 100%` of a container whose aspect ratio need not
 * match the diagram's. Screen-to-diagram coordinate conversions must use
 * this instead of the raw element rect, or the mapping drifts by the size of
 * the (invisible) letterbox margin.
 *
 * Falls back to `elementRect` unchanged when it has no area, matching the
 * degenerate-size guard callers already apply to it.
 */
export function contentRect(elementRect: Rect, viewBox: ViewBox): Rect {
	if (elementRect.width <= 0 || elementRect.height <= 0) return elementRect;
	const scale = Math.min(
		elementRect.width / viewBox.width,
		elementRect.height / viewBox.height,
	);
	const width = viewBox.width * scale;
	const height = viewBox.height * scale;
	return {
		left: elementRect.left + (elementRect.width - width) / 2,
		top: elementRect.top + (elementRect.height - height) / 2,
		width,
		height,
	};
}

/**
 * Converts a client-space point into viewBox coordinates. Returns `null` when
 * the element has no area or the result is not finite, so a wheel event on a
 * zero-sized (e.g. hidden) SVG cannot write NaN into the viewBox (#317).
 */
export function viewBoxPointFromClient(
	elementRect: Rect,
	viewBox: ViewBox,
	client: { clientX: number; clientY: number },
): { x: number; y: number } | null {
	const rect = contentRect(elementRect, viewBox);
	if (!(rect.width > 0) || !(rect.height > 0)) return null;
	const x =
		viewBox.x + ((client.clientX - rect.left) / rect.width) * viewBox.width;
	const y =
		viewBox.y + ((client.clientY - rect.top) / rect.height) * viewBox.height;
	if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
	return { x, y };
}

/** Returns the original viewBox, undoing any zoom/pan applied to it. */
export function resetViewBox(original: ViewBox): ViewBox {
	return original;
}

const KEY_ZOOM_FACTOR = 1.15;
const KEY_PAN_RATIO = 0.1;

/**
 * Keyboard counterpart of wheel / drag / double-click (#752): `+` (or `=`) and
 * `-` zoom around the centre, arrows move the view by a tenth of its size, `0`
 * resets. Returns `null` for other keys and when the view would not change, so
 * the caller can leave the event to scroll the note.
 */
export function viewBoxForKey(
	current: ViewBox,
	original: ViewBox,
	key: string,
): ViewBox | null {
	const centre = {
		x: current.x + current.width / 2,
		y: current.y + current.height / 2,
	};
	const move = (dx: number, dy: number) =>
		clampViewBox(
			{
				...current,
				x: current.x + dx * current.width * KEY_PAN_RATIO,
				y: current.y + dy * current.height * KEY_PAN_RATIO,
			},
			original,
		);
	let next: ViewBox;
	switch (key) {
		case "+":
		case "=":
			next = zoomViewBox(current, original, KEY_ZOOM_FACTOR, centre);
			break;
		case "-":
			next = zoomViewBox(current, original, 1 / KEY_ZOOM_FACTOR, centre);
			break;
		case "0":
			next = resetViewBox(original);
			break;
		case "ArrowLeft":
			next = move(-1, 0);
			break;
		case "ArrowRight":
			next = move(1, 0);
			break;
		case "ArrowUp":
			next = move(0, -1);
			break;
		case "ArrowDown":
			next = move(0, 1);
			break;
		default:
			return null;
	}
	return formatViewBox(next) === formatViewBox(current) ? null : next;
}

/**
 * Clamps a zoomed/panned viewBox so it never shows area outside the diagram's
 * natural bounds (`original`) — panning stops at the edge instead of revealing
 * empty space.
 */
function clampViewBox(box: ViewBox, original: ViewBox): ViewBox {
	const maxX = original.x + original.width - box.width;
	const maxY = original.y + original.height - box.height;
	// When the zoomed box is larger than the original on an axis (can't happen
	// given MIN_SCALE = 1, but guarded for safety), center it instead of clamping
	// into an inverted range.
	const x =
		maxX >= original.x
			? Math.min(Math.max(box.x, original.x), maxX)
			: original.x;
	const y =
		maxY >= original.y
			? Math.min(Math.max(box.y, original.y), maxY)
			: original.y;
	return { x, y, width: box.width, height: box.height };
}
