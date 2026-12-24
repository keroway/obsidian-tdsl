// @vitest-environment happy-dom
import { transformSync } from "esbuild";
import { afterEach, describe, expect, it, vi } from "vitest";
import mainSource from "./main.ts?raw";
import { applyRootAccessibility } from "./svg-accessibility";
import {
	collectIgnoredDirectives,
	filterInfos,
	filterWarnings,
	splitWikidataNotices,
} from "./utils";

/**
 * Guards the XSS-safe insertion invariant (#734): the rendered SVG reaches the
 * DOM as a node parsed by `DOMParser`, never through `innerHTML`.
 *
 * Runs the real `TdslPreview.renderDiagram`, extracted by source-slicing (see
 * `main-preview-unload.test.ts`), with a cache hit that supplies a hostile SVG.
 */
function loadPreview(svg: string) {
	const { code } = transformSync(
		`${mainSource.slice(
			mainSource.indexOf("class TdslPreview"),
			mainSource.indexOf("function renderSvg("),
		)}\nreturn TdslPreview;`,
		{ loader: "ts", target: "es2022" },
	);
	const deps = {
		MarkdownRenderChild: class {},
		resolveRenderOptions: () => ({ fit: false }),
		parseRenderDirectives: () => ({}),
		renderCacheKey: () => "key",
		svgRenderCache: { get: () => ({ svg, diagnostics: [] }) },
		applyRootAccessibility,
		extractTimelineTitle: () => "T",
		addItemTooltips: () => () => {},
		splitWikidataNotices,
		collectIgnoredDirectives,
		filterInfos,
		filterWarnings,
		idleScheduler: { schedule: () => () => {} },
	};
	const TdslPreview = new Function(...Object.keys(deps), code)(
		...Object.values(deps),
	);
	const preview = new TdslPreview();
	preview.source = "";
	preview.settings = { panZoom: false };
	preview.addCopySvgToolbar = () => {};
	preview.showErrors = vi.fn();
	return preview;
}

async function render(svg: string) {
	const preview = loadPreview(svg);
	const wrapper = document.createElement("div");
	const innerHtmlSet = vi.fn();
	Object.defineProperty(wrapper, "innerHTML", { set: innerHtmlSet });
	// Remember the parsed root: adoption moves it out of the parsed document.
	const parsedRoots: Element[] = [];
	const parseFromString = DOMParser.prototype.parseFromString;
	const parse = vi
		.spyOn(DOMParser.prototype, "parseFromString")
		.mockImplementation(function (this: DOMParser, source, type) {
			const doc = parseFromString.call(this, source, type);
			parsedRoots.push(doc.documentElement);
			return doc;
		});
	const appended = vi.spyOn(wrapper, "appendChild");
	await preview.renderDiagram(wrapper);
	return { preview, wrapper, innerHtmlSet, parse, parsedRoots, appended };
}

const HOSTILE_SVG = [
	'<svg xmlns="http://www.w3.org/2000/svg" onload="globalThis.pwned=1">',
	"<script>globalThis.pwned=1</script>",
	'<rect onclick="globalThis.pwned=1" width="1" height="1"/>',
	"</svg>",
].join("");

describe("SVG insertion stays XSS-safe (#734)", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("adopts the DOMParser-parsed SVG root without assigning innerHTML", async () => {
		const { preview, wrapper, innerHtmlSet, parse, parsedRoots, appended } =
			await render(HOSTILE_SVG);

		expect(preview.showErrors).not.toHaveBeenCalled();
		expect(innerHtmlSet).not.toHaveBeenCalled();
		expect(parse).toHaveBeenCalledWith(HOSTILE_SVG, "image/svg+xml");
		expect(appended).toHaveBeenCalledTimes(1);
		const inserted = wrapper.firstElementChild;
		expect(inserted?.localName).toBe("svg");
		expect(inserted).toBe(parsedRoots[0]);
		expect(inserted?.ownerDocument).toBe(document);
	});

	it("inserts nothing and shows an error when parsing fails", async () => {
		const { preview, wrapper, innerHtmlSet, appended } = await render(
			'<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>',
		);

		expect(preview.showErrors).toHaveBeenCalledWith(wrapper, [
			"Internal error: renderer returned invalid SVG",
		]);
		expect(appended).not.toHaveBeenCalled();
		expect(innerHtmlSet).not.toHaveBeenCalled();
	});
});
