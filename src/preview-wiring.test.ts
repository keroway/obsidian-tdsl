// @vitest-environment happy-dom
import { transformSync } from "esbuild";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mainSource from "./main.ts?raw";
import { renderCacheKey, SvgLruCache } from "./render-cache";
import { applyRootAccessibility } from "./svg-accessibility";
import {
	attachUnknownLaneLines,
	collectIgnoredDirectives,
	DEFAULT_SETTINGS,
	diagnosticParts,
	exceedsLargeDiagramThreshold,
	extractTimelineTitle,
	filterErrors,
	filterInfos,
	filterWarnings,
	LARGE_DIAGRAM_ITEM_THRESHOLD,
	lintIssueParts,
	parseDiagnostics,
	parseLintIssues,
	parseRenderDirectives,
	resolveEditorColumn,
	resolveEditorLine,
	resolveRenderOptions,
	SYNTAX_REFERENCE_URL,
	splitWikidataNotices,
} from "./utils";

type ElOptions = {
	cls?: string;
	text?: string;
	href?: string;
	attr?: Record<string, string>;
};

/** The subset of Obsidian's HTMLElement helpers that `TdslPreview` calls. */
const domHelpers = {
	createEl(this: HTMLElement, tag: string, o: ElOptions = {}) {
		const el = this.ownerDocument.createElement(tag);
		if (o.cls) el.className = o.cls;
		if (o.text) el.textContent = o.text;
		if (o.href) el.setAttribute("href", o.href);
		for (const [k, v] of Object.entries(o.attr ?? {})) el.setAttribute(k, v);
		this.appendChild(el);
		return el;
	},
	createDiv(this: HTMLElement & { createEl: CreateEl }, o?: ElOptions) {
		return this.createEl("div", o);
	},
	createSpan(this: HTMLElement & { createEl: CreateEl }, o?: ElOptions) {
		return this.createEl("span", o);
	},
	addClass(this: HTMLElement, cls: string) {
		this.classList.add(cls);
	},
	empty(this: HTMLElement) {
		this.replaceChildren();
	},
};
type CreateEl = (tag: string, o?: ElOptions) => HTMLElement;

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

const SMALL = [
	'timeline "T" { unit year; range 0..100; }',
	'lane "Main" as main',
	'span main 10..50 "X" {};',
].join("\n");

const LARGE = [
	'timeline "T" { unit year; range 0..100; }',
	'lane "Main" as main',
	...Array.from(
		{ length: LARGE_DIAGRAM_ITEM_THRESHOLD + 1 },
		() => 'span main 10..50 "X" {};',
	),
].join("\n");

const LINT_ISSUE = {
	code: "start_gt_end",
	severity: "warning",
	line: 3,
	message: "start is after end",
	fixable: false,
};

/** Builds the real `TdslPreview` from main.ts with a manually driven idle queue. */
function setup(
	source: string,
	lintSource: () => string = () => JSON.stringify([LINT_ISSUE]),
	checkSource: () => string = () => "[]",
	editorContext: {
		/** `null` means no Markdown view is active. */
		viewPath?: string | null;
		section?: { lineStart: number } | null;
	} = {},
	renderer: {
		cache?: SvgLruCache;
		render?: () => string;
	} = {},
) {
	const { viewPath = "Note.md", section = { lineStart: 4 } } = editorContext;
	const { code } = transformSync(
		`${mainSource.slice(
			mainSource.indexOf("class TdslPreview"),
			mainSource.indexOf("function renderSvg("),
		)}\nreturn TdslPreview;`,
		{ loader: "ts", target: "es2022" },
	);
	const log = {
		renders: 0,
		tooltipDisposals: 0,
		cursor: [] as { line: number; ch: number }[],
		/** Editor calls in order, with the arguments of `scrollIntoView`. */
		editorCalls: [] as unknown[][],
	};
	const idle = new Set<() => void>();
	class MarkdownView {}
	const deps = {
		MarkdownRenderChild: class {
			containerEl: HTMLElement;
			constructor(containerEl: HTMLElement) {
				this.containerEl = containerEl;
			}
		},
		MarkdownView,
		exceedsLargeDiagramThreshold,
		resolveRenderOptions,
		parseRenderDirectives,
		renderCacheKey,
		svgRenderCache: renderer.cache ?? new SvgLruCache(),
		ensureWasm: async () => {},
		check_source: checkSource,
		SYNTAX_REFERENCE_URL,
		parseDiagnostics,
		attachUnknownLaneLines,
		filterErrors,
		lint_source: lintSource,
		renderSvg: () => {
			log.renders++;
			return (
				renderer.render?.() ??
				'<svg xmlns="http://www.w3.org/2000/svg" class="tdsl-root"/>'
			);
		},
		applyRootAccessibility,
		extractTimelineTitle,
		addItemTooltips: () => () => {
			log.tooltipDisposals++;
		},
		splitWikidataNotices,
		filterInfos,
		collectIgnoredDirectives,
		filterWarnings,
		idleScheduler: {
			schedule: (task: () => void) => {
				idle.add(task);
				return () => idle.delete(task);
			},
		},
		parseLintIssues,
		lintIssueParts,
		diagnosticParts,
		resolveEditorLine,
		resolveEditorColumn,
	};
	const TdslPreview = new Function(...Object.keys(deps), code)(
		...Object.values(deps),
	);

	const view = Object.assign(new MarkdownView(), {
		file: { path: viewPath },
		editor: {
			// The fence opens on note line 4, so body line 3 is note line 7.
			getLine: (line: number) => `> ${source.split("\n")[line - 5]}`,
			setCursor: (pos: { line: number; ch: number }) => {
				log.cursor.push(pos);
				log.editorCalls.push(["setCursor"]);
			},
			scrollIntoView: (range: unknown, center?: boolean) =>
				log.editorCalls.push(["scrollIntoView", range, center]),
			focus: () => log.editorCalls.push(["focus"]),
		},
	});
	const container = document.body.appendChild(document.createElement("div"));
	const preview = new TdslPreview(
		container,
		source,
		{ ...DEFAULT_SETTINGS, panZoom: false },
		{
			workspace: {
				getActiveViewOfType: () => (viewPath === null ? null : view),
			},
		},
		{ sourcePath: "Note.md", getSectionInfo: () => section },
	);
	const runIdle = () => {
		for (const task of [...idle]) {
			idle.delete(task);
			task();
		}
	};
	return { preview, container, log, idle, runIdle };
}

const svgIn = (el: Element) => el.querySelector("svg.tdsl-root");

describe("large diagram guard wiring (#735)", () => {
	it("renders a small diagram immediately", async () => {
		const { preview, container, log } = setup(SMALL);
		await preview.onload();

		expect(log.renders).toBe(1);
		expect(svgIn(container)).not.toBeNull();
		expect(container.querySelector(".tdsl-large-guard-button")).toBeNull();
	});

	it("holds a large diagram back until the button is clicked", async () => {
		const { preview, container, log } = setup(LARGE);
		await preview.onload();

		expect(log.renders).toBe(0);
		expect(svgIn(container)).toBeNull();
		const button = container.querySelector<HTMLButtonElement>(
			".tdsl-large-guard-button",
		);
		expect(button?.textContent).toBe("Render diagram");

		button?.click();
		await expect.poll(() => svgIn(container)).not.toBeNull();
		expect(log.renders).toBe(1);
		expect(container.querySelector(".tdsl-large-guard")).toBeNull();
	});
});

describe("render cache wiring (#847)", () => {
	const VALID =
		'<svg xmlns="http://www.w3.org/2000/svg" class="tdsl-root"></svg>';
	const WARNING = JSON.stringify([
		{ severity: "warning", line: 3, col: 1, message: "careful" },
	]);

	it("does not cache an SVG that XML parsing rejects", async () => {
		const cache = new SvgLruCache();
		const outputs = ["<svg", VALID];
		const renderer = { cache, render: () => outputs.shift() as string };
		const first = setup(SMALL, undefined, undefined, undefined, renderer);
		await first.preview.onload();
		expect(first.container.textContent).toContain(
			"Internal error: renderer returned invalid SVG",
		);

		const second = setup(SMALL, undefined, undefined, undefined, renderer);
		await second.preview.onload();
		expect(second.log.renders).toBe(1);
		expect(svgIn(second.container)).not.toBeNull();
	});

	it("reuses a valid SVG and its warnings without recompiling", async () => {
		const cache = new SvgLruCache();
		let checks = 0;
		const check = () => {
			checks++;
			return WARNING;
		};
		const first = setup(SMALL, undefined, check, undefined, { cache });
		await first.preview.onload();
		const second = setup(SMALL, undefined, check, undefined, { cache });
		await second.preview.onload();

		expect(checks).toBe(1);
		expect(first.log.renders + second.log.renders).toBe(1);
		expect(svgIn(second.container)).not.toBeNull();
		expect(second.container.textContent).toContain("careful");
	});
});

describe("render directive wrapper wiring (#849)", () => {
	const wrapperIn = (el: Element) => el.querySelector(".tdsl-preview");

	it("reflects scale: fit and an explicit theme on the wrapper", async () => {
		const { preview, container } = setup(
			["//! scale: fit", "//! theme: dark", SMALL].join("\n"),
		);
		await preview.onload();

		expect(wrapperIn(container)?.classList.contains("tdsl-fit")).toBe(true);
		expect(wrapperIn(container)?.getAttribute("data-tdsl-theme")).toBe("dark");
	});

	it("sets neither with the default settings", async () => {
		const { preview, container } = setup(SMALL);
		await preview.onload();

		expect(wrapperIn(container)?.classList.contains("tdsl-fit")).toBe(false);
		expect(wrapperIn(container)?.hasAttribute("data-tdsl-theme")).toBe(false);
	});
});

describe("ignored directive notice wiring (#850)", () => {
	const SOURCE = [SMALL, "//! theme: darkk"].join("\n");
	const noticesIn = (el: Element) =>
		[...el.querySelectorAll(".tdsl-notice-warning")].map((n) => n.textContent);

	it("shows the warning under the diagram, also on a cache hit", async () => {
		const cache = new SvgLruCache();
		const first = setup(SOURCE, undefined, undefined, undefined, { cache });
		await first.preview.onload();
		const second = setup(SOURCE, undefined, undefined, undefined, { cache });
		await second.preview.onload();

		const expected = [
			expect.stringMatching(
				/Line 4\b.*Invalid value `darkk` for `theme` was ignored\./,
			),
		];
		expect(noticesIn(first.container)).toEqual(expected);
		expect(second.log.renders).toBe(0);
		expect(noticesIn(second.container)).toEqual(expected);
	});
});

describe("tooltip cleanup wiring (#366)", () => {
	it("disposes the item tooltips on unload", async () => {
		const { preview, log } = setup(SMALL);
		await preview.onload();
		expect(log.tooltipDisposals).toBe(0);

		preview.onunload();
		expect(log.tooltipDisposals).toBe(1);
	});
});

describe("lint banner wiring (#735)", () => {
	it("shows lint issues only once the idle task runs", async () => {
		const { preview, container, runIdle } = setup(SMALL);
		await preview.onload();
		expect(container.querySelector(".tdsl-lint-banner")).toBeNull();

		runIdle();
		expect(container.querySelector(".tdsl-lint-banner")?.textContent).toBe(
			"⚠ [start_gt_end] Line 3: start is after end",
		);
	});

	it("reports a lint_source failure and keeps the diagram (#209)", async () => {
		const { preview, container, runIdle } = setup(SMALL, () => {
			throw new Error("boom");
		});
		await preview.onload();
		runIdle();

		expect(container.querySelector(".tdsl-lint-banner")?.textContent).toContain(
			"Could not check lint issues: Error: boom",
		);
		expect(svgIn(container)).not.toBeNull();
	});

	it("reports unreadable check_source output without rendering (#831)", async () => {
		const { preview, container, log } = setup(
			SMALL,
			undefined,
			() => "not json",
		);
		await preview.onload();

		expect(container.textContent).toContain(
			"Internal error: could not parse diagnostics from the renderer",
		);
		expect(log.renders).toBe(0);
		expect(svgIn(container)).toBeNull();
	});

	it("reports unreadable lint_source output and keeps the diagram (#831)", async () => {
		const { preview, container, runIdle } = setup(SMALL, () => "not json");
		await preview.onload();
		runIdle();

		expect(container.querySelector(".tdsl-lint-banner")?.textContent).toContain(
			"Could not check lint issues: Error: could not parse lint issues from the renderer",
		);
		expect(svgIn(container)).not.toBeNull();
	});

	it("cancels the pending idle task on unload", async () => {
		const { preview, idle } = setup(SMALL);
		await preview.onload();
		expect(idle.size).toBe(1);

		preview.onunload();
		expect(idle.size).toBe(0);
	});

	it.each([
		["click", new MouseEvent("click")],
		["Enter", new KeyboardEvent("keydown", { key: "Enter" })],
		["Space", new KeyboardEvent("keydown", { key: " " })],
	])("moves the cursor from a lint row on %s (#566)", async (_, event) => {
		const { preview, container, log, runIdle } = setup(SMALL);
		await preview.onload();
		runIdle();

		container.querySelector(".tdsl-line-link")?.dispatchEvent(event);
		// Lint issues carry no column, so the cursor lands at column 0.
		expect(log.cursor).toEqual([{ line: 7, ch: 0 }]);
	});

	it.each([
		["another note is active", { viewPath: "Other.md" }],
		["no Markdown view is active", { viewPath: null }],
		["the block has no section info", { section: null }],
	])("leaves the cursor alone when %s (#759)", async (_, editorContext) => {
		const { preview, container, log, runIdle } = setup(
			SMALL,
			undefined,
			undefined,
			editorContext,
		);
		await preview.onload();
		runIdle();

		const link = container.querySelector(".tdsl-line-link");
		expect(link).not.toBeNull();
		link?.dispatchEvent(new MouseEvent("click"));
		expect(log.cursor).toEqual([]);
	});

	it("moves the cursor to the line and column of a compile error (#566)", async () => {
		const error = { severity: "error", line: 3, col: 6, message: "bad" };
		const { preview, container, log } = setup(SMALL, undefined, () =>
			JSON.stringify([error]),
		);
		await preview.onload();

		container
			.querySelector(".tdsl-line-link")
			?.dispatchEvent(new MouseEvent("click"));
		// Column 6 of the body line, shifted by the "> " prefix in the note.
		expect(log.cursor).toEqual([{ line: 7, ch: 7 }]);
	});

	it("scrolls to the jumped line and focuses the editor (#853)", async () => {
		const { preview, container, log, runIdle } = setup(SMALL);
		await preview.onload();
		runIdle();

		container
			.querySelector(".tdsl-line-link")
			?.dispatchEvent(new MouseEvent("click"));
		const pos = { line: 7, ch: 0 };
		expect(log.editorCalls).toEqual([
			["setCursor"],
			["scrollIntoView", { from: pos, to: pos }, true],
			["focus"],
		]);
	});
});

describe("syntax reference link wiring (#853)", () => {
	it.each([
		[
			"a compile error",
			() => JSON.stringify([{ severity: "error", line: 3, message: "bad" }]),
		],
		["an internal error", () => "not json"],
	])("is added below %s", async (_, checkSource) => {
		const { preview, container } = setup(SMALL, undefined, checkSource);
		await preview.onload();

		const link = container.querySelector(".tdsl-error + a.tdsl-error-help");
		expect(link?.getAttribute("href")).toBe(SYNTAX_REFERENCE_URL);
		expect(link?.getAttribute("target")).toBe("_blank");
		expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
	});
});
