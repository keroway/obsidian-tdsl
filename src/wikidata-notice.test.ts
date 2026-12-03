// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import * as wasm from "@keroway/tdsl-wasm";
import { transformSync } from "esbuild";
import { beforeAll, describe, expect, it } from "vitest";
import mainSource from "./main.ts?raw";
import {
	collectIgnoredDirectives,
	type Diagnostic,
	filterInfos,
	filterWarnings,
	splitWikidataNotices,
} from "./utils";

const MESSAGE =
	"`import wikidata` is not executed inside Obsidian. Only static items are shown.";

beforeAll(() => {
	wasm.initSync({
		module: readFileSync("node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm"),
	});
});

const source = (imports: string) =>
	[
		'timeline "T" { unit year; range 0..100; }',
		imports,
		'lane "Main" as main {}',
		'span main 10..50 "X" { id "x"; };',
	].join("\n");

/** Runs the real `TdslPreview.renderDiagram` and records every notice. */
async function renderNotices(src: string, extra: Diagnostic[] = []) {
	const { code } = transformSync(
		`${mainSource.slice(
			mainSource.indexOf("class TdslPreview"),
			mainSource.indexOf("function renderSvg("),
		)}\nreturn TdslPreview;`,
		{ loader: "ts", target: "es2022" },
	);
	const diagnostics = [
		...(JSON.parse(wasm.check_source(src)) as Diagnostic[]),
		...extra,
	];
	const deps = {
		MarkdownRenderChild: class {},
		resolveRenderOptions: () => ({ fit: false }),
		parseRenderDirectives: () => ({}),
		renderCacheKey: () => "key",
		svgRenderCache: {
			get: () => ({
				svg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
				diagnostics,
			}),
		},
		applyRootAccessibility: () => {},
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
	const preview = new TdslPreview({}, src, {}, {}, {});
	preview.source = src;
	preview.settings = { panZoom: false };
	preview.addCopySvgToolbar = () => {};
	const notices: { line: number; message: string }[] = [];
	preview.showNotice = (_: unknown, __: string, d: Diagnostic) => {
		notices.push({ line: d.line, message: d.message });
	};
	const errors: unknown[] = [];
	preview.showErrors = (_: unknown, e: unknown) => errors.push(e);
	let directDivs = 0;
	await preview.renderDiagram({
		addClass: () => {},
		setAttribute: () => {},
		appendChild: () => {},
		createDiv: () => {
			directDivs += 1;
			return { createSpan: () => {} };
		},
	});
	expect(errors).toEqual([]);
	expect(directDivs).toBe(0);
	return notices;
}

describe("Wikidata import notice (#613)", () => {
	it("shows one notice with the line for one import", async () => {
		expect(await renderNotices(source("import wikidata {}"))).toEqual([
			{ line: 2, message: MESSAGE },
		]);
	});

	it("shows nothing without an import", async () => {
		expect(await renderNotices(source(""))).toEqual([]);
	});

	it("keeps other info diagnostics", async () => {
		const other = { severity: "info", message: "other", line: 3, col: 1 };
		expect(await renderNotices(source("import wikidata {}"), [other])).toEqual([
			{ line: 2, message: MESSAGE },
			{ line: 3, message: "other" },
		]);
	});

	it("falls back to a position-less notice when the renderer reports none", () => {
		expect(splitWikidataNotices("import wikidata {}", []).wikidata).toEqual([
			{ severity: "info", message: MESSAGE, line: 0, col: 0 },
		]);
	});
});
