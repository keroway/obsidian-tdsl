import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";
import mainSource from "./main.ts?raw";
import { populateRenderOptions } from "./render-options";
import { replaceEmbeddedSvg } from "./standalone-html";
import { hasNonFiniteRootSize, nonFiniteSizeError } from "./svg-size";
import type { ResolvedRender } from "./utils";

const SOURCE = 'timeline "Rome" { unit year; range 0..100; }';
const SVG = '<svg width="10" height="10" viewBox="0 0 10 10"></svg>';
const SCALED_SVG = '<svg width="20" height="10" viewBox="0 0 20 10"></svg>';
const HTML = `<html><body>${SVG}</body></html>`;

function resolved(overrides: Partial<ResolvedRender> = {}): ResolvedRender {
	return { scale: 0, laneHeight: 0, ...overrides } as ResolvedRender;
}

type RenderSvg = (source: string, r: ResolvedRender) => string;
type RenderHtml = (
	source: string,
	r: ResolvedRender,
	onFallback?: (reason: string) => void,
) => string;

/**
 * Builds the real `renderSvg` / `renderStandaloneHtml` / `createRenderOptions`
 * from main.ts with only the WASM boundary stubbed.
 */
function setup(
	stubs: {
		svg?: () => string;
		html?: () => string;
		rejectTheme?: boolean;
	} = {},
) {
	const { code } = transformSync(
		`${mainSource.slice(
			mainSource.indexOf("function renderSvg("),
			mainSource.indexOf("class TdslFullscreenModal"),
		)}\nreturn { renderSvg, renderStandaloneHtml };`,
		{ loader: "ts", target: "es2022" },
	);
	const log = {
		instances: [] as { frees: number }[],
		svgCalls: [] as [string, number, unknown][],
		htmlCalls: [] as [string, unknown][],
	};
	class JsRenderOptions {
		frees = 0;
		constructor() {
			log.instances.push(this);
		}
		set theme(_: string) {
			if (stubs.rejectTheme) throw new Error("bad theme");
		}
		free() {
			this.frees++;
		}
	}
	const deps = {
		JsRenderOptions,
		render_svg_from_source_with_options: (
			source: string,
			scale: number,
			opts: unknown,
		) => {
			log.svgCalls.push([source, scale, opts]);
			return stubs.svg ? stubs.svg() : SCALED_SVG;
		},
		render_html_from_source_with_options: (source: string, opts: unknown) => {
			log.htmlCalls.push([source, opts]);
			return stubs.html ? stubs.html() : HTML;
		},
		populateRenderOptions,
		hasNonFiniteRootSize,
		nonFiniteSizeError,
		replaceEmbeddedSvg,
	};
	const fns = new Function(...Object.keys(deps), code)(
		...Object.values(deps),
	) as { renderSvg: RenderSvg; renderStandaloneHtml: RenderHtml };
	return { ...fns, log };
}

const frees = (log: { instances: { frees: number }[] }) =>
	log.instances.map((o) => o.frees);

describe("renderSvg", () => {
	it("passes a fresh options instance per call and never frees a consumed one", () => {
		const { renderSvg, log } = setup();

		expect(renderSvg(SOURCE, resolved({ scale: 2 }))).toBe(SCALED_SVG);
		renderSvg(SOURCE, resolved({ scale: 2 }));

		expect(log.svgCalls).toEqual([
			[SOURCE, 2, log.instances[0]],
			[SOURCE, 2, log.instances[1]],
		]);
		expect(log.instances[0]).not.toBe(log.instances[1]);
		expect(frees(log)).toEqual([0, 0]);
	});

	it("does not double free when the render itself throws", () => {
		const { renderSvg, log } = setup({
			svg: () => {
				throw new Error("render failed");
			},
		});

		expect(() => renderSvg(SOURCE, resolved())).toThrow("render failed");
		expect(frees(log)).toEqual([0]);
	});

	it("frees exactly once when an option setter throws", () => {
		const { renderSvg, log } = setup({ rejectTheme: true });

		expect(() => renderSvg(SOURCE, resolved({ theme: "dark" }))).toThrow(
			"bad theme",
		);
		expect(frees(log)).toEqual([1]);
		expect(log.svgCalls).toEqual([]);
	});

	it("rejects an SVG whose root size is not finite", () => {
		const { renderSvg } = setup({
			svg: () => '<svg width="inf" viewBox="0 0 inf 120"></svg>',
		});
		const r = resolved({ scale: 1e308 });

		expect(() => renderSvg(SOURCE, r)).toThrow(nonFiniteSizeError(r).message);
	});
});

describe("renderStandaloneHtml", () => {
	it("keeps the WASM page as is when scale is auto (0)", () => {
		const { renderStandaloneHtml, log } = setup();

		expect(renderStandaloneHtml(SOURCE, resolved())).toBe(HTML);
		expect(log.svgCalls).toEqual([]);
		expect(log.htmlCalls).toEqual([[SOURCE, log.instances[0]]]);
		expect(frees(log)).toEqual([0]);
	});

	it("swaps in a scaled SVG when scale is positive", () => {
		const { renderStandaloneHtml, log } = setup();

		expect(renderStandaloneHtml(SOURCE, resolved({ scale: 2 }))).toBe(
			`<html><body>${SCALED_SVG}</body></html>`,
		);
		expect(log.svgCalls).toEqual([[SOURCE, 2, log.instances[1]]]);
		expect(frees(log)).toEqual([0, 0]);
	});

	it("reports the fallback when the page has no <svg> to swap", () => {
		const { renderStandaloneHtml } = setup({ html: () => "<html></html>" });
		const reasons: string[] = [];

		const html = renderStandaloneHtml(
			SOURCE,
			resolved({ scale: 2 }),
			(reason) => reasons.push(reason),
		);

		expect(html).toBe("<html></html>");
		expect(reasons).toEqual([expect.stringContaining("no <svg>")]);
	});

	it("does not double free when the HTML render throws", () => {
		const { renderStandaloneHtml, log } = setup({
			html: () => {
				throw new Error("html failed");
			},
		});

		expect(() => renderStandaloneHtml(SOURCE, resolved())).toThrow(
			"html failed",
		);
		expect(frees(log)).toEqual([0]);
	});
});
