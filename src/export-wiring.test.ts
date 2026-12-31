// @vitest-environment happy-dom
import { transformSync } from "esbuild";
import { beforeEach, describe, expect, it } from "vitest";
import { buildExportStyles, embedExportStyles } from "./export-styles";
import mainSource from "./main.ts?raw";
import {
	createFallbackCollector,
	embedEventLabelStyle,
	replaceEmbeddedSvg,
	resolveStandaloneHtmlRender,
} from "./standalone-html";
import {
	applyAccessibilityToHtmlString,
	applyAccessibilityToSvgString,
} from "./svg-accessibility";
import {
	extractTimelineTitle,
	parseRenderDirectives,
	type ResolvedRender,
	resolveRenderOptions,
	resolveUniqueVaultPath,
} from "./utils";

const SOURCE = 'timeline "Rome" { unit year; range 0..100; }';
const RENDERED_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" class="tdsl-root" role="img" aria-label="timeline" viewBox="0 0 10 10"></svg>';
const RENDERED_HTML = `<!DOCTYPE html><html><head></head><body>${RENDERED_SVG}</body></html>`;

/**
 * Builds the real `TdslPreview` from main.ts with its I/O boundaries recorded.
 * `overrides` replaces individual boundaries to drive the failure branches.
 */
function setup(
	existingPaths: string[] = [],
	overrides: Record<string, unknown> = {},
) {
	const { code } = transformSync(
		`${mainSource.slice(
			mainSource.indexOf("class TdslPreview"),
			mainSource.indexOf("function renderSvg("),
		)}\nreturn TdslPreview;`,
		{ loader: "ts", target: "es2022" },
	);
	const log = {
		renders: [] as ResolvedRender[],
		texts: [] as string[],
		pngSources: [] as string[],
		images: [] as [Blob, string][],
		files: [] as [string, string][],
		notices: [] as string[],
		errors: [] as [string, unknown][],
	};
	const png = new Blob(["png"], { type: "image/png" });
	class TFile {
		basename = "Note";
		parent = { path: "notes" };
	}
	const deps = {
		MarkdownRenderChild: class {},
		TFile,
		Notice: class {
			constructor(message: string) {
				log.notices.push(message);
			}
		},
		ensureWasm: async () => {},
		logError: (context: string, e: unknown) => log.errors.push([context, e]),
		normalizePath: (p: string) => p,
		renderSvg: (_: string, r: ResolvedRender) => {
			log.renders.push(r);
			return RENDERED_SVG;
		},
		renderStandaloneHtml: (_: string, r: ResolvedRender) => {
			log.renders.push(r);
			return RENDERED_HTML;
		},
		copyTextToClipboard: async (text: string) => {
			log.texts.push(text);
			return "copied";
		},
		copyImageToClipboard: async (blob: Blob, type: string) => {
			log.images.push([blob, type]);
			return "copied";
		},
		svgToPngBlob: async (svg: string) => {
			log.pngSources.push(svg);
			return png;
		},
		resolveStandaloneHtmlRender,
		resolveRenderOptions,
		parseRenderDirectives,
		extractTimelineTitle,
		embedExportStyles,
		embedEventLabelStyle,
		createFallbackCollector,
		applyAccessibilityToSvgString,
		applyAccessibilityToHtmlString,
		resolveUniqueVaultPath,
		...overrides,
	};
	const TdslPreview = new Function(...Object.keys(deps), code)(
		...Object.values(deps),
	);
	const preview = new TdslPreview();
	preview.source = SOURCE;
	preview.settings = { theme: "auto", scale: "auto" };
	preview.ctx = { sourcePath: "notes/Note.md" };
	preview.app = {
		vault: {
			getAbstractFileByPath: (path: string) => {
				if (path === "notes/Note.md") return new TFile();
				return existingPaths.includes(path) ? {} : null;
			},
			createBinary: async (path: string, data: ArrayBuffer) => {
				log.files.push([path, new TextDecoder().decode(data)]);
			},
		},
	};
	return { preview, log, png };
}

function parseSvg(svg: string): Element {
	return new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
}

function expectExportStyles(svg: string, theme: string): void {
	expect(parseSvg(svg).querySelector("style")?.textContent).toBe(
		buildExportStyles(theme),
	);
}

function expectAccessibleName(root: Element | null): void {
	expect(root?.getAttribute("role")).toBe("group");
	expect(root?.getAttribute("aria-label")).toBe("Rome");
}

describe.each([
	["theme-light", "default"],
	["theme-dark", "dark"],
])("export toolbar wiring under %s (#727)", (bodyClass, theme) => {
	beforeEach(() => {
		document.body.className = bodyClass;
	});

	it("Copy SVG copies a themed, styled and labelled SVG", async () => {
		const { preview, log } = setup();
		await preview.copySvg();

		expect(log.errors).toEqual([]);
		expect(log.renders.map((r) => r.theme)).toEqual([theme]);
		expect(log.texts).toHaveLength(1);
		expectExportStyles(log.texts[0], theme);
		expectAccessibleName(parseSvg(log.texts[0]));
		expect(log.notices).toEqual(["✔ Copied timeline SVG to the clipboard."]);
	});

	it("Copy standalone HTML copies a themed and labelled document", async () => {
		const { preview, log } = setup();
		await preview.copyStandaloneHtml();

		expect(log.errors).toEqual([]);
		expect(log.renders.map((r) => r.theme)).toEqual([theme]);
		expect(log.texts).toHaveLength(1);
		const doc = new DOMParser().parseFromString(log.texts[0], "text/html");
		expectAccessibleName(doc.querySelector("svg"));
		const withoutLabel = embedEventLabelStyle(RENDERED_HTML, theme);
		const css = /<style>([\s\S]*)<\/style>/.exec(withoutLabel)?.[1];
		expect(doc.querySelector("head style")?.textContent).toBe(css);
		expect(log.notices).toEqual([
			"✔ Copied standalone timeline HTML to the clipboard.",
		]);
	});

	it("Copy PNG rasterizes a themed and styled SVG", async () => {
		const { preview, log, png } = setup();
		await preview.copyPng();

		expect(log.errors).toEqual([]);
		expect(log.renders.map((r) => r.theme)).toEqual([theme]);
		expect(log.pngSources).toHaveLength(1);
		expectExportStyles(log.pngSources[0], theme);
		expect(log.images).toEqual([[png, "image/png"]]);
		expect(log.notices).toEqual(["✔ Copied timeline PNG to the clipboard."]);
	});

	it("Save as file writes next to the note without overwriting", async () => {
		const { preview, log } = setup(["notes/Note-timeline.svg"]);
		await preview.saveSvgToVault();

		expect(log.errors).toEqual([]);
		expect(log.renders.map((r) => r.theme)).toEqual([theme]);
		expect(log.files.map(([path]) => path)).toEqual([
			"notes/Note-timeline-2.svg",
		]);
		expectExportStyles(log.files[0][1], theme);
		expectAccessibleName(parseSvg(log.files[0][1]));
	});
});

type ExportMethod =
	"copySvg" | "copyStandaloneHtml" | "copyPng" | "saveSvgToVault";

describe("export failure notices (#829)", () => {
	const boom = new Error("boom");
	const fail = () => {
		throw boom;
	};
	const saveFailed = "Timeline DSL: Could not save the timeline to the vault.";
	const unavailable = "Timeline DSL: Clipboard API is unavailable.";

	beforeEach(() => {
		document.body.className = "theme-light";
	});

	it.each<[ExportMethod, string, string, string]>([
		["copySvg", "copyTextToClipboard", "unavailable", unavailable],
		[
			"copySvg",
			"copyTextToClipboard",
			"failed",
			"Timeline DSL: Could not copy SVG to the clipboard.",
		],
		["copyStandaloneHtml", "copyTextToClipboard", "unavailable", unavailable],
		[
			"copyStandaloneHtml",
			"copyTextToClipboard",
			"failed",
			"Timeline DSL: Could not copy standalone HTML to the clipboard.",
		],
		["copyPng", "copyImageToClipboard", "unavailable", unavailable],
		[
			"copyPng",
			"copyImageToClipboard",
			"failed",
			"Timeline DSL: Could not copy PNG to the clipboard.",
		],
	])("%s reports when %s returns %s", async (method, dep, result, notice) => {
		const { preview, log } = setup([], { [dep]: async () => result });
		await preview[method]();

		expect(log.notices).toEqual([notice]);
	});

	it.each<[ExportMethod, string, string, string]>([
		[
			"copySvg",
			"renderSvg",
			"copy SVG",
			"Timeline DSL: Could not generate SVG.",
		],
		[
			"copyStandaloneHtml",
			"renderStandaloneHtml",
			"copy standalone HTML",
			"Timeline DSL: Could not generate standalone HTML.",
		],
		[
			"copyPng",
			"renderSvg",
			"copy PNG",
			"Timeline DSL: Could not generate a PNG image.",
		],
		["saveSvgToVault", "renderSvg", "save SVG to vault", saveFailed],
	])(
		"%s reports and logs when %s throws",
		async (method, dep, context, notice) => {
			const { preview, log } = setup([], { [dep]: fail });
			await preview[method]();

			expect(log.notices).toEqual([notice]);
			expect(log.errors).toEqual([[context, boom]]);
		},
	);

	it("saveSvgToVault reports and logs a createBinary rejection", async () => {
		const { preview, log } = setup();
		preview.app.vault.createBinary = async () => fail();
		await preview.saveSvgToVault();

		expect(log.notices).toEqual([saveFailed]);
		expect(log.errors).toEqual([["save SVG to vault", boom]]);
	});

	it.each<[string, (onFallback: (reason: string) => void) => string]>([
		["</head>", () => `<html><body>${RENDERED_SVG}</body></html>`],
		[
			"<svg>",
			(onFallback) =>
				replaceEmbeddedSvg(
					"<html><head></head><body></body></html>",
					RENDERED_SVG,
					onFallback,
				),
		],
	])(
		"Copy standalone HTML warns when the document has no %s",
		async (_, render) => {
			const { preview, log } = setup([], {
				renderStandaloneHtml: (
					_source: string,
					_render: ResolvedRender,
					onFallback: (reason: string) => void,
				) => render(onFallback),
			});
			await preview.copyStandaloneHtml();

			expect(log.notices).toEqual([
				"Timeline DSL: Standalone HTML lacks some styling.",
				"✔ Copied standalone timeline HTML to the clipboard.",
			]);
			expect(log.errors.map(([context]) => context)).toEqual([
				"standalone HTML export (degraded)",
			]);
		},
	);
});
