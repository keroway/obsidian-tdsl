import { describe, expect, it } from "vitest";
import {
	contentRect,
	formatViewBox,
	panViewBox,
	parseViewBox,
	resetViewBox,
	type ViewBox,
	viewBoxForKey,
	viewBoxPointFromClient,
	zoomViewBox,
} from "./pan-zoom";

const original: ViewBox = { x: 0, y: 0, width: 800, height: 400 };

describe("viewBoxForKey (#752)", () => {
	const zoomed: ViewBox = { x: 200, y: 100, width: 400, height: 200 };

	it.each([
		["ArrowLeft", { x: 160, y: 100, width: 400, height: 200 }],
		["ArrowRight", { x: 240, y: 100, width: 400, height: 200 }],
		["ArrowUp", { x: 200, y: 80, width: 400, height: 200 }],
		["ArrowDown", { x: 200, y: 120, width: 400, height: 200 }],
		["0", original],
	])("applies %s", (key, expected) => {
		expect(viewBoxForKey(zoomed, original, key)).toEqual(expected);
	});

	it.each(["+", "="])("zooms in around the centre with %s", (key) => {
		const next = viewBoxForKey(zoomed, original, key) as ViewBox;
		expect(next.width).toBeCloseTo(400 / 1.15);
		expect(next.x + next.width / 2).toBeCloseTo(400);
		expect(next.y + next.height / 2).toBeCloseTo(200);
	});

	it("zooms out with -", () => {
		const next = viewBoxForKey(zoomed, original, "-") as ViewBox;
		expect(next.width).toBeCloseTo(400 * 1.15);
	});

	it.each(["-", "0", "ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"])(
		"returns null when %s cannot change the full view",
		(key) => {
			expect(viewBoxForKey(original, original, key)).toBeNull();
		},
	);

	it("returns null for unrelated keys", () => {
		expect(viewBoxForKey(zoomed, original, "Tab")).toBeNull();
	});
});

describe("parseViewBox", () => {
	it("parses a well-formed viewBox string", () => {
		expect(parseViewBox("0 0 800 400")).toEqual(original);
	});

	it("tolerates extra whitespace between numbers", () => {
		expect(parseViewBox("  0   0  800   400 ")).toEqual(original);
	});

	it("returns null for the wrong number of components", () => {
		expect(parseViewBox("0 0 800")).toBeNull();
	});

	it("returns null for non-numeric components", () => {
		expect(parseViewBox("0 0 800 auto")).toBeNull();
	});

	it("returns null for a non-positive width or height", () => {
		expect(parseViewBox("0 0 0 400")).toBeNull();
		expect(parseViewBox("0 0 800 -1")).toBeNull();
	});
});

describe("formatViewBox", () => {
	it("round-trips through parseViewBox", () => {
		const box: ViewBox = { x: 10, y: -5, width: 200, height: 100 };
		expect(parseViewBox(formatViewBox(box))).toEqual(box);
	});
});

describe("zoomViewBox", () => {
	it("shrinks the viewBox when zooming in (factor > 1)", () => {
		const next = zoomViewBox(original, original, 2, { x: 400, y: 200 });
		expect(next.width).toBeCloseTo(400);
		expect(next.height).toBeCloseTo(200);
	});

	it("keeps the focus point stationary within the viewBox", () => {
		const focus = { x: 200, y: 100 };
		const next = zoomViewBox(original, original, 2, focus);
		// focus sits at 25% across / down the original box; it must stay there.
		expect((focus.x - next.x) / next.width).toBeCloseTo(
			(focus.x - original.x) / original.width,
		);
		expect((focus.y - next.y) / next.height).toBeCloseTo(
			(focus.y - original.y) / original.height,
		);
	});

	it("clamps zoom-in at MAX_SCALE instead of shrinking indefinitely", () => {
		let box = original;
		for (let i = 0; i < 20; i++) {
			box = zoomViewBox(box, original, 2, { x: 400, y: 200 });
		}
		const again = zoomViewBox(box, original, 2, { x: 400, y: 200 });
		expect(again).toEqual(box);
	});

	it("never zooms out past the original viewBox (MIN_SCALE = 1)", () => {
		const zoomedOut = zoomViewBox(original, original, 0.5, { x: 400, y: 200 });
		expect(zoomedOut).toEqual(original);
	});

	it("is a no-op when the clamped scale does not change", () => {
		const next = zoomViewBox(original, original, 0.9, { x: 400, y: 200 });
		expect(next).toEqual(original);
	});
});

describe("panViewBox", () => {
	it("moves the viewBox origin opposite to a positive screen-pixel delta", () => {
		const zoomed = zoomViewBox(original, original, 2, { x: 400, y: 200 });
		const panned = panViewBox(
			zoomed,
			original,
			{ x: 40, y: 0 },
			{ width: 400, height: 200 },
		);
		// zoomed viewBox is 400x200 over a 400x200px element: 1:1 px-to-unit ratio.
		expect(panned.x).toBeCloseTo(zoomed.x - 40);
		expect(panned.y).toBeCloseTo(zoomed.y);
	});

	it("clamps panning at the original viewBox's edges", () => {
		const zoomed = zoomViewBox(original, original, 2, { x: 0, y: 0 });
		const panned = panViewBox(
			zoomed,
			original,
			{ x: -10000, y: -10000 },
			{ width: 400, height: 200 },
		);
		expect(panned.x).toBeGreaterThanOrEqual(original.x);
		expect(panned.y).toBeGreaterThanOrEqual(original.y);
		expect(panned.x + panned.width).toBeLessThanOrEqual(
			original.x + original.width + 1e-6,
		);
		expect(panned.y + panned.height).toBeLessThanOrEqual(
			original.y + original.height + 1e-6,
		);
	});

	it("returns the input unchanged when the element has zero size", () => {
		expect(
			panViewBox(original, original, { x: 10, y: 10 }, { width: 0, height: 0 }),
		).toEqual(original);
	});
});

describe("resetViewBox", () => {
	it("returns the original viewBox", () => {
		expect(resetViewBox(original)).toEqual(original);
	});
});

describe("contentRect", () => {
	it("returns the element rect unchanged when its aspect ratio matches the viewBox", () => {
		const rect = { left: 10, top: 20, width: 800, height: 400 };
		expect(contentRect(rect, original)).toEqual(rect);
	});

	it("letterboxes vertically when the element is taller than the viewBox aspect ratio (#244)", () => {
		// 800x400 viewBox in an 800x800 square element (e.g. Fullscreen) is
		// scaled to fit width, leaving a 200px margin above and below.
		const rect = contentRect(
			{ left: 0, top: 0, width: 800, height: 800 },
			original,
		);
		expect(rect).toEqual({ left: 0, top: 200, width: 800, height: 400 });
	});

	it("letterboxes horizontally when the element is wider than the viewBox aspect ratio", () => {
		const rect = contentRect(
			{ left: 0, top: 0, width: 1600, height: 400 },
			original,
		);
		expect(rect).toEqual({ left: 400, top: 0, width: 800, height: 400 });
	});

	it("returns the input unchanged when the element has zero size", () => {
		const rect = { left: 0, top: 0, width: 0, height: 0 };
		expect(contentRect(rect, original)).toEqual(rect);
	});
});

describe("viewBoxPointFromClient", () => {
	const full = { left: 0, top: 0, width: 800, height: 400 };
	const zero = { left: 0, top: 0, width: 0, height: 0 };

	it("maps a client point into viewBox coordinates", () => {
		expect(
			viewBoxPointFromClient(full, original, { clientX: 400, clientY: 200 }),
		).toEqual({ x: 400, y: 200 });
	});

	it("returns null for a zero-sized element so NaN never reaches the viewBox (#317)", () => {
		expect(
			viewBoxPointFromClient(zero, original, { clientX: 0, clientY: 0 }),
		).toBeNull();
	});

	it("returns null for non-finite client coordinates", () => {
		expect(
			viewBoxPointFromClient(full, original, {
				clientX: Number.NaN,
				clientY: 0,
			}),
		).toBeNull();
	});

	it("zooms normally once the element regains its size", () => {
		expect(
			viewBoxPointFromClient(zero, original, { clientX: 0, clientY: 0 }),
		).toBeNull();
		const focus = viewBoxPointFromClient(full, original, {
			clientX: 400,
			clientY: 200,
		});
		expect(focus).not.toBeNull();
		if (!focus) return;
		const zoomed = zoomViewBox(original, original, 1.15, focus);
		expect(Number.isFinite(zoomed.x)).toBe(true);
		expect(zoomed.width).toBeCloseTo(800 / 1.15);
	});
});
