// @vitest-environment happy-dom
import { transformSync } from "esbuild";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mainSource from "./main.ts?raw";
import panZoomSourceRaw from "./pan-zoom.ts?raw";
import { renderCacheKey, SvgLruCache } from "./render-cache";
import { applyRootAccessibility } from "./svg-accessibility";
import {
	attachUnknownLaneLines,
	collectIgnoredDirectives,
	DEFAULT_SETTINGS,
	exceedsLargeDiagramThreshold,
	extractTimelineTitle,
	filterErrors,
	filterInfos,
	filterWarnings,
	parseDiagnostics,
	parseRenderDirectives,
	resolveRenderOptions,
	splitWikidataNotices,
} from "./utils";

type ElOptions = {
	cls?: string;
	text?: string;
	attr?: Record<string, string>;
};
type CreateEl = (tag: string, o?: ElOptions) => HTMLElement;

/** The subset of Obsidian's HTMLElement helpers used by the sliced code. */
const domHelpers = {
	createEl(this: HTMLElement, tag: string, o: ElOptions = {}) {
		const el = this.ownerDocument.createElement(tag);
		if (o.cls) el.className = o.cls;
		if (o.text) el.textContent = o.text;
		for (const [k, v] of Object.entries(o.attr ?? {})) el.setAttribute(k, v);
		this.appendChild(el);
		return el;
	},
	createDiv(this: HTMLElement & { createEl: CreateEl }, o?: ElOptions) {
		return this.createEl("div", o);
	},
	addClass(this: HTMLElement, cls: string) {
		this.classList.add(cls);
	},
	removeClass(this: HTMLElement, cls: string) {
		this.classList.remove(cls);
	},
};

beforeAll(() => {
	Object.assign(HTMLElement.prototype, domHelpers);
});
afterAll(() => {
	for (const name of Object.keys(domHelpers)) {
		delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
	}
});
beforeEach(() => {
	document.body.replaceChildren();
});

const SOURCE = [
	'timeline "T" { unit year; range 0..100; }',
	'lane "Main" as main',
	'span main 10..50 "X" {};',
].join("\n");

// A view already zoomed to half of the full 800x400 diagram, so it can pan.
const ZOOMED_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" class="tdsl-root" viewBox="200 100 400 200" data-tdsl-full-view-box="0 0 800 400"/>';

/** Renders the real inline `TdslPreview` with the real `setupPanZoom`. */
async function renderInline(panZoom: boolean) {
	const panZoomSource = panZoomSourceRaw.split("export ").join("");
	const previewSource = mainSource.slice(
		mainSource.indexOf("class TdslPreview"),
		mainSource.indexOf("function renderSvg("),
	);
	const setupSource = mainSource.slice(
		mainSource.indexOf("const ZOOM_WHEEL_FACTOR"),
		mainSource.indexOf("export default class TimelineDslPlugin"),
	);
	const { code } = transformSync(
		`${panZoomSource}\n${setupSource}\n${previewSource}\nreturn TdslPreview;`,
		{ loader: "ts", target: "es2022" },
	);

	const opened: { app: unknown; svg: SVGSVGElement }[] = [];
	const app = {};
	const deps = {
		MarkdownRenderChild: class {
			containerEl: HTMLElement;
			constructor(containerEl: HTMLElement) {
				this.containerEl = containerEl;
			}
		},
		TdslFullscreenModal: class {
			private readonly entry: { app: unknown; svg: SVGSVGElement };
			constructor(modalApp: unknown, svg: SVGSVGElement) {
				this.entry = { app: modalApp, svg };
			}
			open() {
				opened.push(this.entry);
			}
		},
		exceedsLargeDiagramThreshold,
		resolveRenderOptions,
		parseRenderDirectives,
		renderCacheKey,
		svgRenderCache: new SvgLruCache(),
		ensureWasm: async () => {},
		check_source: () => "[]",
		parseDiagnostics,
		attachUnknownLaneLines,
		filterErrors,
		lint_source: () => "[]",
		renderSvg: () => ZOOMED_SVG,
		applyRootAccessibility,
		extractTimelineTitle,
		addItemTooltips: () => () => {},
		splitWikidataNotices,
		filterInfos,
		collectIgnoredDirectives,
		filterWarnings,
		idleScheduler: { schedule: () => () => {} },
	};
	const TdslPreview = new Function(...Object.keys(deps), code)(
		...Object.values(deps),
	);

	const container = document.body.appendChild(document.createElement("div"));
	const preview = new TdslPreview(
		container,
		SOURCE,
		{ ...DEFAULT_SETTINGS, panZoom },
		app,
		{ sourcePath: "Note.md", getSectionInfo: () => null },
	);
	await preview.onload();

	const wrapper = container.querySelector(".tdsl-preview") as HTMLElement;
	const svg = wrapper.querySelector("svg.tdsl-root") as SVGSVGElement;
	Object.defineProperty(svg, "getBoundingClientRect", {
		value: () => ({ left: 0, top: 0, width: 800, height: 400 }),
	});
	Object.defineProperty(svg, "setPointerCapture", { value: () => {} });
	Object.defineProperty(svg, "releasePointerCapture", { value: () => {} });
	Object.defineProperty(svg, "hasPointerCapture", { value: () => false });
	const fullscreenButton = () =>
		[...wrapper.querySelectorAll("button")].find(
			(b) => b.textContent === "Fullscreen",
		);
	return { wrapper, svg, app, opened, fullscreenButton };
}

function drag(svg: SVGSVGElement) {
	svg.dispatchEvent(
		new PointerEvent("pointerdown", {
			button: 0,
			pointerId: 1,
			clientX: 400,
			clientY: 200,
		}),
	);
	svg.dispatchEvent(
		new PointerEvent("pointermove", {
			pointerId: 1,
			clientX: 500,
			clientY: 250,
		}),
	);
}

describe("inline preview pan/zoom wiring (#750)", () => {
	it("wires pan/zoom and a Fullscreen button when enabled", async () => {
		const { wrapper, svg, app, opened, fullscreenButton } =
			await renderInline(true);

		expect(wrapper.classList.contains("tdsl-pannable")).toBe(true);
		fullscreenButton()?.click();
		expect(opened).toHaveLength(1);
		expect(opened[0]?.app).toBe(app);
		expect(opened[0]?.svg).toBe(svg);
	});

	it("adds neither when disabled, and dragging leaves the view alone", async () => {
		const { wrapper, svg, fullscreenButton } = await renderInline(false);

		expect(wrapper.querySelector(".tdsl-toolbar")).not.toBeNull();
		expect(wrapper.classList.contains("tdsl-pannable")).toBe(false);
		expect(fullscreenButton()).toBeUndefined();
		drag(svg);
		expect(svg.getAttribute("viewBox")).toBe("200 100 400 200");
	});

	it("moves the viewBox against the drag direction", async () => {
		const { svg } = await renderInline(true);

		drag(svg);

		// 800px shows 400 units, so (+100px, +50px) is (-50, -25) units.
		expect(svg.getAttribute("viewBox")).toBe("150 75 400 200");
	});
});

describe("inline preview keyboard pan/zoom (#752)", () => {
	const press = (
		target: Element,
		key: string,
		init: KeyboardEventInit = {},
	) => {
		const ev = new KeyboardEvent("keydown", {
			key,
			bubbles: true,
			cancelable: true,
			...init,
		});
		target.dispatchEvent(ev);
		return ev;
	};

	it("focuses the SVG and applies keys to its viewBox", async () => {
		const { svg } = await renderInline(true);

		expect(svg.getAttribute("tabindex")).toBe("0");
		expect(press(svg, "ArrowRight").defaultPrevented).toBe(true);
		expect(svg.getAttribute("viewBox")).toBe("240 100 400 200");
		press(svg, "0");
		expect(svg.getAttribute("viewBox")).toBe("0 0 800 400");
	});

	it("leaves unhandled keys, limits, shortcuts and item keys alone", async () => {
		const { svg } = await renderInline(true);
		const item = svg.appendChild(
			document.createElementNS("http://www.w3.org/2000/svg", "g"),
		);

		expect(press(svg, "a").defaultPrevented).toBe(false);
		expect(press(svg, "-", { ctrlKey: true }).defaultPrevented).toBe(false);
		expect(press(svg, "+", { metaKey: true }).defaultPrevented).toBe(false);
		expect(press(item, "ArrowRight").defaultPrevented).toBe(false);
		expect(svg.getAttribute("viewBox")).toBe("200 100 400 200");

		press(svg, "0");
		expect(press(svg, "ArrowDown").defaultPrevented).toBe(false);
	});

	it("does nothing when pan/zoom is disabled", async () => {
		const { svg } = await renderInline(false);

		expect(svg.hasAttribute("tabindex")).toBe(false);
		expect(press(svg, "ArrowRight").defaultPrevented).toBe(false);
		expect(svg.getAttribute("viewBox")).toBe("200 100 400 200");
	});
});
