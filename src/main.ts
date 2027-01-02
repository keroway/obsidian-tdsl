import init, {
	check_source,
	format_source,
	JsRenderOptions,
	lint_fix_source,
	lint_source,
	render_html_from_source_with_options,
	render_svg_from_source_with_options,
} from "@keroway/tdsl-wasm";
// esbuild inlines the WASM binary via `loader: { '.wasm': 'binary' }`
// so init() receives a BufferSource directly instead of fetching a URL.
import wasmBytes from "@keroway/tdsl-wasm/tdsl_wasm_bg.wasm";
import {
	type App,
	type Editor,
	type MarkdownPostProcessorContext,
	MarkdownRenderChild,
	MarkdownView,
	Modal,
	Notice,
	normalizePath,
	Plugin,
	PluginSettingTab,
	Setting,
	SuggestModal,
	type TextComponent,
	TFile,
} from "obsidian";
import { copyImageToClipboard, copyTextToClipboard } from "./clipboard";
import { tdslEditorHighlight } from "./editor-highlight";
import { createEscapeListener } from "./escape-listener";
import { embedExportStyles } from "./export-styles";
import { idleScheduler } from "./idle-scheduler";
import { logError } from "./log-error";
import { rerenderMarkdownPreviewView } from "./obsidian-rerender";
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
import { svgToPngBlob } from "./png-export";
import { renderCacheKey, SvgLruCache } from "./render-cache";
import { populateRenderOptions } from "./render-options";
import {
	createFallbackCollector,
	embedEventLabelStyle,
	replaceEmbeddedSvg,
	resolveStandaloneHtmlRender,
} from "./standalone-html";
import {
	applyAccessibilityToHtmlString,
	applyAccessibilityToSvgString,
	applyRootAccessibility,
} from "./svg-accessibility";
import { hasNonFiniteRootSize, nonFiniteSizeError } from "./svg-size";
import {
	filterTemplates,
	renderTemplateInsertion,
	type TimelineTemplate,
} from "./templates";
import { createTooltipVisibility, placeTooltip } from "./tooltip-visibility";
import {
	attachUnknownLaneLines,
	collectIgnoredDirectives,
	commitScaleInput,
	DEFAULT_SETTINGS,
	type DiagnosticParts,
	debounce,
	diagnosticParts,
	exceedsLargeDiagramThreshold,
	extractTimelineTitle,
	filterErrors,
	filterInfos,
	filterWarnings,
	isRecognizedLaneHeightInput,
	lintIssueParts,
	parseDiagnostics,
	parseLaneHeightSetting,
	parseLintIssues,
	parseRenderDirectives,
	planFenceTransform,
	resolveEditorColumn,
	resolveEditorLine,
	resolveRenderOptions,
	resolveUniqueVaultPath,
	SYNTAX_REFERENCE_URL,
	sanitizeSettings,
	splitWikidataNotices,
	type TdslSettings,
} from "./utils";
import { createWasmInitializer } from "./wasm-init";

const ensureWasm = createWasmInitializer(async () => {
	await init(wasmBytes as unknown as Parameters<typeof init>[0]);
});

// Process-local: previews can reuse an SVG while Obsidian re-renders a block.
const svgRenderCache = new SvgLruCache();

class TdslPreview extends MarkdownRenderChild {
	private readonly source: string;
	private readonly settings: TdslSettings;
	private readonly app: App;
	private readonly ctx: MarkdownPostProcessorContext;
	private cancelPendingLint: (() => void) | null = null;
	private unloaded = false;
	private disposeTooltips: () => void = () => {};
	private userAcceptedLargeDiagram = false;

	constructor(
		container: HTMLElement,
		source: string,
		settings: TdslSettings,
		app: App,
		ctx: MarkdownPostProcessorContext,
	) {
		super(container);
		this.app = app;
		this.ctx = ctx;
		this.source = source;
		this.settings = settings;
	}

	async onload(): Promise<void> {
		const wrapper = this.containerEl.createDiv({ cls: "tdsl-preview" });
		// A very large diagram's SVG generation, XML parsing, and DOM
		// construction can block the main thread; guard it behind an explicit
		// confirmation instead of rendering unconditionally. The check is a
		// lightweight source scan (no WASM call) so it costs nothing for the
		// overwhelming majority of diagrams that stay under the threshold.
		if (
			!this.userAcceptedLargeDiagram &&
			exceedsLargeDiagramThreshold(this.source)
		) {
			this.showLargeDiagramGuard(wrapper);
			return;
		}
		await this.renderDiagram(wrapper);
	}

	private async renderDiagram(wrapper: HTMLElement): Promise<void> {
		// Resolve before lookup: source plus these effective options determine output.
		const r = resolveRenderOptions(
			parseRenderDirectives(this.source),
			this.settings,
		);
		const cacheKey = renderCacheKey(this.source, r);
		if (r.fit) wrapper.addClass("tdsl-fit");
		if (r.theme) wrapper.setAttribute("data-tdsl-theme", r.theme); // styles.css (#397)

		try {
			let cached = svgRenderCache.get(cacheKey);
			if (!cached) {
				await ensureWasm();
				// The block may have been unloaded while WASM was initializing.
				if (this.unloaded) return;

				// check_source returns JSON: [{severity, message, line, col}]
				const diagnostics = parseDiagnostics(check_source(this.source));
				if (diagnostics === null) {
					this.showErrors(wrapper, [
						"Internal error: could not parse diagnostics from the renderer",
					]);
					return;
				}
				const errors = attachUnknownLaneLines(filterErrors(diagnostics), () =>
					lint_source(this.source),
				);
				if (errors.length > 0) {
					this.showErrorDiagnostics(wrapper, errors);
					return;
				}

				cached = { svg: renderSvg(this.source, r), diagnostics };
			}

			// Parse as SVG/XML — avoids innerHTML and does not execute scripts or event handlers.
			const doc = new DOMParser().parseFromString(cached.svg, "image/svg+xml");
			const parseError = doc.querySelector("parsererror");
			if (parseError) {
				this.showErrors(wrapper, [
					"Internal error: renderer returned invalid SVG",
				]);
				return;
			}
			// Only SVG that also parsed as XML is cacheable (#847).
			if (!svgRenderCache.get(cacheKey)) svgRenderCache.set(cacheKey, cached);
			// Attach accessibility attributes before adopting the node into the document.
			// Using setAttribute / createElementNS avoids innerHTML and keeps the
			// XSS-safe invariant intact.
			const root = doc.documentElement;
			applyRootAccessibility(
				doc,
				root,
				extractTimelineTitle(this.source) ?? "Timeline",
			);
			const adopted = document.adoptNode(root) as unknown as SVGSVGElement;
			wrapper.appendChild(adopted);
			this.addCopySvgToolbar(wrapper, adopted);
			this.disposeTooltips = addItemTooltips(wrapper);
			// Independent of `tdsl-fit` / horizontal-scroll display: pan/zoom
			// rewrites `viewBox`, which is orthogonal to how the SVG's CSS box is
			// sized, so it composes with either display mode without conflict.
			if (this.settings.panZoom) setupPanZoom(wrapper, adopted);

			// Warn when import wikidata blocks are silently skipped (no network in browser).
			const { wikidata, others } = splitWikidataNotices(
				this.source,
				filterInfos(cached.diagnostics),
			);

			// Diagnostics are cached with SVG so a hit has the same non-error UI.
			// Ignored `//!` directives derive from the source (cache key): recompute (#517).
			for (const d of [
				...wikidata,
				...collectIgnoredDirectives(this.source),
				...filterWarnings(cached.diagnostics),
			]) {
				this.showNotice(wrapper, "warning", d);
			}
			for (const d of others) {
				this.showNotice(wrapper, "info", d);
			}

			// Lint is auxiliary information, so leave the initial render path free
			// for the SVG and schedule it once the browser is idle.
			this.cancelPendingLint = idleScheduler.schedule(() => {
				this.cancelPendingLint = null;
				if (this.unloaded) return;
				this.showLintIssues(wrapper);
			});
		} catch (e) {
			if (this.unloaded) return;
			this.showErrors(wrapper, [String(e)]);
		}
	}

	/**
	 * Shown instead of rendering when `estimateItemCount` exceeds
	 * `LARGE_DIAGRAM_ITEM_THRESHOLD`. Clicking through re-runs `onload()` via
	 * the `userAcceptedLargeDiagram` flag, which is per-instance: switching
	 * away and back to the note re-creates the `MarkdownRenderChild` and asks
	 * again.
	 */
	private showLargeDiagramGuard(wrapper: HTMLElement): void {
		const notice = wrapper.createDiv({
			cls: "tdsl-notice tdsl-notice-info tdsl-large-guard",
		});
		notice.createSpan({ text: "ℹ " });
		notice.createSpan({
			text: "This is a large diagram. Rendering it may briefly block the UI.",
		});
		const button = wrapper.createEl("button", {
			text: "Render diagram",
			cls: "tdsl-toolbar-button tdsl-large-guard-button",
			attr: { type: "button" },
		});
		button.addEventListener("click", () => {
			this.userAcceptedLargeDiagram = true;
			wrapper.empty();
			void this.renderDiagram(wrapper);
		});
	}

	onunload(): void {
		this.unloaded = true;
		this.cancelPendingLint?.();
		this.cancelPendingLint = null;
		this.disposeTooltips();
		this.disposeTooltips = () => {};
	}

	private showLintIssues(wrapper: HTMLElement): void {
		try {
			const parsed = parseLintIssues(lint_source(this.source));
			if (parsed === null) {
				throw new Error("could not parse lint issues from the renderer");
			}
			const lintIssues = parsed.filter((i) => i.code !== "parse_error");
			if (lintIssues.length === 0 || this.unloaded) return;
			const lintBanner = wrapper.createDiv({ cls: "tdsl-lint-banner" });
			for (const issue of lintIssues) {
				const row = lintBanner.createDiv({
					cls: "tdsl-notice tdsl-notice-warning",
				});
				row.createSpan({ text: "⚠ " });
				this.appendDiagnosticLine(row, lintIssueParts(issue));
			}
		} catch (e) {
			// Lint failures must not affect the already-rendered timeline, but
			// silently dropping them made a broken `lint_source` invisible to
			// both users and developers (issue #209). Report it the same way
			// other non-fatal failures in this class do: an inline notice.
			if (this.unloaded) return;
			const banner = wrapper.createDiv({ cls: "tdsl-lint-banner" });
			const row = banner.createDiv({ cls: "tdsl-notice tdsl-notice-warning" });
			row.createSpan({ text: "⚠ " });
			row.createSpan({
				text: `Timeline DSL: Could not check lint issues: ${String(e)}`,
			});
		}
	}

	/** Adds the reusable-export toolbar after a successful safe SVG adoption. */
	private addCopySvgToolbar(wrapper: HTMLElement, svgEl: SVGSVGElement): void {
		const toolbar = wrapper.createDiv({
			cls: "tdsl-toolbar",
			attr: { role: "toolbar", "aria-label": "Timeline actions" },
		});
		// Fullscreen exists to give pan/zoom room to work in (#171); hide it
		// alongside pan/zoom itself when the user has opted out.
		if (this.settings.panZoom) {
			const fullscreenButton = toolbar.createEl("button", {
				text: "Fullscreen",
				cls: "tdsl-toolbar-button",
				attr: { type: "button" },
			});
			fullscreenButton.addEventListener("click", () => {
				new TdslFullscreenModal(this.app, svgEl).open();
			});
		}
		const copyButton = toolbar.createEl("button", {
			text: "Copy SVG",
			cls: "tdsl-toolbar-button",
			attr: { type: "button" },
		});
		copyButton.addEventListener("click", () => {
			void this.copySvg();
		});
		const copyHtmlButton = toolbar.createEl("button", {
			text: "Copy standalone HTML",
			cls: "tdsl-toolbar-button",
			attr: { type: "button" },
		});
		copyHtmlButton.addEventListener("click", () => {
			void this.copyStandaloneHtml();
		});
		const copyPngButton = toolbar.createEl("button", {
			text: "Copy PNG",
			cls: "tdsl-toolbar-button",
			attr: { type: "button" },
		});
		copyPngButton.addEventListener("click", () => {
			void this.copyPng();
		});
		const saveButton = toolbar.createEl("button", {
			text: "Save as file",
			cls: "tdsl-toolbar-button",
			attr: { type: "button" },
		});
		saveButton.addEventListener("click", () => {
			void this.saveSvgToVault();
		});
	}

	/**
	 * Copies a standalone SVG: forced theme plus embedded export styles, for the
	 * same reason as `copyPng` — a pasted SVG has no `.tdsl-preview` host CSS.
	 */
	private async copySvg(): Promise<void> {
		try {
			await ensureWasm();
			const render = resolveStandaloneHtmlRender(
				resolveRenderOptions(parseRenderDirectives(this.source), this.settings),
				document.body.classList.contains("theme-dark"),
			);
			const svg = applyAccessibilityToSvgString(
				embedExportStyles(renderSvg(this.source, render), render.theme),
				extractTimelineTitle(this.source) ?? "Timeline",
			);
			switch (await copyTextToClipboard(svg)) {
				case "copied":
					new Notice("✔ Copied timeline SVG to the clipboard.");
					break;
				case "unavailable":
					new Notice("Timeline DSL: Clipboard API is unavailable.");
					break;
				case "failed":
					new Notice("Timeline DSL: Could not copy SVG to the clipboard.");
					break;
			}
		} catch (e) {
			logError("copy SVG", e);
			new Notice("Timeline DSL: Could not generate SVG.");
		}
	}

	private async copyStandaloneHtml(): Promise<void> {
		try {
			await ensureWasm();
			const render = resolveStandaloneHtmlRender(
				resolveRenderOptions(parseRenderDirectives(this.source), this.settings),
				document.body.classList.contains("theme-dark"),
			);
			const { onFallback, summary } = createFallbackCollector();
			const html = applyAccessibilityToHtmlString(
				embedEventLabelStyle(
					renderStandaloneHtml(this.source, render, onFallback),
					render.theme,
					onFallback,
				),
				extractTimelineTitle(this.source) ?? "Timeline",
			);
			const degraded = summary();
			if (degraded) {
				logError("standalone HTML export (degraded)", degraded);
				new Notice("Timeline DSL: Standalone HTML lacks some styling.");
			}
			switch (await copyTextToClipboard(html)) {
				case "copied":
					new Notice("✔ Copied standalone timeline HTML to the clipboard.");
					break;
				case "unavailable":
					new Notice("Timeline DSL: Clipboard API is unavailable.");
					break;
				case "failed":
					new Notice(
						"Timeline DSL: Could not copy standalone HTML to the clipboard.",
					);
					break;
			}
		} catch (e) {
			logError("copy standalone HTML", e);
			new Notice("Timeline DSL: Could not generate standalone HTML.");
		}
	}

	/**
	 * Renders a copy of the SVG with a forced (non-`"auto"`) renderer theme,
	 * then rasterizes it to PNG for the clipboard.
	 *
	 * A forced theme is required because `svgToPngBlob` loads the SVG in an
	 * isolated `<img>` context that cannot see `.tdsl-preview`'s host CSS —
	 * the same reason `copyStandaloneHtml` forces a theme above.
	 */
	private async copyPng(): Promise<void> {
		try {
			await ensureWasm();
			const render = resolveStandaloneHtmlRender(
				resolveRenderOptions(parseRenderDirectives(this.source), this.settings),
				document.body.classList.contains("theme-dark"),
			);
			const svg = embedExportStyles(
				renderSvg(this.source, render),
				render.theme,
			);
			const blob = await svgToPngBlob(svg);
			switch (await copyImageToClipboard(blob, "image/png")) {
				case "copied":
					new Notice("✔ Copied timeline PNG to the clipboard.");
					break;
				case "unavailable":
					new Notice("Timeline DSL: Clipboard API is unavailable.");
					break;
				case "failed":
					new Notice("Timeline DSL: Could not copy PNG to the clipboard.");
					break;
			}
		} catch (e) {
			logError("copy PNG", e);
			new Notice("Timeline DSL: Could not generate a PNG image.");
		}
	}

	/**
	 * Renders a copy of the SVG with a forced (non-`"auto"`) renderer theme
	 * and saves it into the vault next to the current note, so it can be
	 * reused with `![[...]]`.
	 *
	 * A forced theme is required for the same reason as `copyPng`: an
	 * `![[...]]` embed renders the saved SVG's own markup directly, with no
	 * `.tdsl-preview` host CSS wrapping it, so any colour that depends on
	 * that external stylesheet would embed as black/unset.
	 *
	 * Resolution policy (recorded on issue #156): SVG, saved next to the
	 * current note, named `<note>-timeline.svg`. A name collision appends
	 * `-2`, `-3`, ... — an existing file is never overwritten.
	 */
	private async saveSvgToVault(): Promise<void> {
		try {
			await ensureWasm();
			const render = resolveStandaloneHtmlRender(
				resolveRenderOptions(parseRenderDirectives(this.source), this.settings),
				document.body.classList.contains("theme-dark"),
			);
			const svg = applyAccessibilityToSvgString(
				embedExportStyles(renderSvg(this.source, render), render.theme),
				extractTimelineTitle(this.source) ?? "Timeline",
			);

			const noteFile = this.app.vault.getAbstractFileByPath(
				this.ctx.sourcePath,
			);
			const baseName =
				noteFile instanceof TFile ? noteFile.basename : "timeline";
			const folder =
				noteFile instanceof TFile &&
				noteFile.parent &&
				noteFile.parent.path !== "/"
					? noteFile.parent.path
					: "";

			const path = resolveUniqueVaultPath(
				folder,
				`${baseName}-timeline`,
				"svg",
				(p) => this.app.vault.getAbstractFileByPath(normalizePath(p)) !== null,
			);
			await this.app.vault.createBinary(
				normalizePath(path),
				new TextEncoder().encode(svg).buffer as ArrayBuffer,
			);
			new Notice(`✔ Saved timeline to ${path}. Embed it with ![[${path}]].`);
		} catch (e) {
			logError("save SVG to vault", e);
			new Notice("Timeline DSL: Could not save the timeline to the vault.");
		}
	}

	/**
	 * Moves the cursor to the note line a diagnostic points at.
	 *
	 * Only acts when the active Markdown view is the note this block lives in:
	 * the same rendered block can sit in a background pane or an embed, and
	 * jumping the *other* note's cursor would be worse than doing nothing.
	 */
	private jumpToBlockLine(blockLine: number, col?: number): void {
		const section = this.ctx.getSectionInfo(this.containerEl);
		if (!section) return;

		const line = resolveEditorLine(section.lineStart, blockLine);
		if (line === null) return;

		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view || view.file?.path !== this.ctx.sourcePath) return;

		const editorLine = view.editor.getLine(line) ?? "";
		const ch = resolveEditorColumn(editorLine, this.source, blockLine, col);
		const pos = { line, ch };
		view.editor.setCursor(pos);
		view.editor.scrollIntoView({ from: pos, to: pos }, true);
		view.editor.focus();
	}

	/**
	 * Renders `Line N` as a clickable element and the rest as plain text.
	 *
	 * Diagnostics arrive with the line number already separated from the
	 * message, so the label is built here rather than parsed back out of a
	 * formatted string.
	 */
	private appendDiagnosticLine(
		parent: HTMLElement,
		parts: DiagnosticParts,
	): void {
		const { prefix, line: blockLine, text, col } = parts;
		if (prefix) parent.createSpan({ text: prefix });
		if (blockLine > 0) {
			const link = parent.createSpan({
				text: `Line ${blockLine}`,
				cls: "tdsl-line-link",
				attr: { role: "button", tabindex: "0" },
			});
			link.addEventListener("click", () =>
				this.jumpToBlockLine(blockLine, col),
			);
			link.addEventListener("keydown", (ev: KeyboardEvent) => {
				if (ev.key === "Enter" || ev.key === " ") {
					ev.preventDefault();
					this.jumpToBlockLine(blockLine, col);
				}
			});
			parent.createSpan({ text: `: ${text}` });
		} else {
			parent.createSpan({ text });
		}
	}

	/** Compile errors, with each `Line N` wired up to jump into the editor. */
	private showErrorDiagnostics(
		container: HTMLElement,
		errors: import("./utils").Diagnostic[],
	): void {
		// <pre> accepts phrasing content, so the clickable spans live inside it
		// and the existing .tdsl-error styling (including white-space: pre-wrap)
		// still applies. createEl/createSpan keep this off innerHTML.
		const pre = container.createEl("pre", { cls: "tdsl-error" });
		pre.createSpan({ text: "Timeline DSL error:\n" });
		errors.forEach((e, i) => {
			this.appendDiagnosticLine(pre, diagnosticParts(e));
			if (i < errors.length - 1) pre.createSpan({ text: "\n" });
		});
		this.appendSyntaxReference(container);
	}

	private showErrors(container: HTMLElement, messages: string[]): void {
		container.createEl("pre", {
			text: `Timeline DSL error:\n${messages.join("\n")}`,
			cls: "tdsl-error",
		});
		this.appendSyntaxReference(container);
	}

	/**
	 * Sibling of the <pre>: the grammar reference is the first thing to reach
	 * for on a syntax error (trailing `;` rules, `start..end` vs `start to end`).
	 */
	private appendSyntaxReference(container: HTMLElement): void {
		container.createEl("a", {
			text: "Syntax reference →",
			cls: "tdsl-error-help",
			href: SYNTAX_REFERENCE_URL,
			attr: { target: "_blank", rel: "noopener noreferrer" },
		});
	}

	private showNotice(
		container: HTMLElement,
		kind: "warning" | "info",
		diag: import("./utils").Diagnostic,
	): void {
		const icon = kind === "warning" ? "⚠ " : "ℹ ";
		const notice = container.createDiv({
			cls: `tdsl-notice tdsl-notice-${kind}`,
		});
		notice.createSpan({ text: icon });
		this.appendDiagnosticLine(notice, diagnosticParts(diag));
	}
}

/**
 * Renders `source` to an SVG string, guaranteeing the `JsRenderOptions`
 * instance is released on every path.
 *
 * A fresh JsRenderOptions is required per call: `render_svg_from_source_with_options`
 * takes ownership of it. wasm-bindgen transfers that ownership by calling
 * `__destroy_into_raw()` *before* entering Rust, so the instance is consumed
 * even when the render itself throws — freeing it again afterwards would be a
 * double free. Hence the flag: `free()` runs only on the paths that throw
 * before ownership moves (e.g. an option setter rejecting a value), which are
 * exactly the paths that would otherwise leak the instance on the WASM heap.
 */
function renderSvg(
	source: string,
	r: ReturnType<typeof resolveRenderOptions>,
): string {
	const opts = createRenderOptions(r);
	let ownedByJs = true;
	try {
		ownedByJs = false;
		const svg = render_svg_from_source_with_options(source, r.scale, opts);
		if (hasNonFiniteRootSize(svg)) throw nonFiniteSizeError(r);
		return svg;
	} finally {
		if (ownedByJs) opts.free();
	}
}

/** Portable document; the HTML API has no `scale`, so swap in a scaled SVG (#340). */
function renderStandaloneHtml(
	source: string,
	r: ReturnType<typeof resolveRenderOptions>,
	onFallback?: (reason: string) => void,
): string {
	const opts = createRenderOptions(r);
	let ownedByJs = true;
	let html: string;
	try {
		ownedByJs = false;
		html = render_html_from_source_with_options(source, opts);
	} finally {
		if (ownedByJs) opts.free();
	}
	return r.scale > 0
		? replaceEmbeddedSvg(html, renderSvg(source, r), onFallback)
		: html;
}

/** Populates a newly allocated options instance for one ownership-transferring call. */
function createRenderOptions(
	r: ReturnType<typeof resolveRenderOptions>,
): JsRenderOptions {
	return populateRenderOptions(() => new JsRenderOptions(), r);
}

/**
 * Full-screen view of a rendered timeline with its own independent pan/zoom
 * state.
 *
 * Clones the already-adopted SVG node (never re-parses the serialized string)
 * so the XSS-safe insertion invariant holds trivially, and so closing the
 * modal cannot affect the inline preview's own pan/zoom position — the two
 * `setupPanZoom()` calls close over separate DOM nodes and never share state.
 */
class TdslFullscreenModal extends Modal {
	private readonly source: SVGSVGElement;
	private disposeTooltips: () => void = () => {};

	constructor(app: App, source: SVGSVGElement) {
		super(app);
		this.source = source;
	}

	onOpen(): void {
		this.modalEl.addClass("tdsl-fullscreen-modal");
		const wrapper = this.contentEl.createDiv({
			cls: "tdsl-preview tdsl-fullscreen-preview",
		});
		// Explicit-theme CSS keys off this attribute on an ancestor .tdsl-preview
		// (#397), so carry it over from the inline wrapper (#399).
		const theme = this.source
			.closest(".tdsl-preview")
			?.getAttribute("data-tdsl-theme");
		if (theme) wrapper.setAttribute("data-tdsl-theme", theme);
		const clone = this.source.cloneNode(true) as SVGSVGElement;
		wrapper.appendChild(clone);
		setupPanZoom(wrapper, clone);
		// The inline wrapper's own tooltip element and listeners are not part of
		// the cloned SVG, so the modal needs its own (#238).
		this.disposeTooltips = addItemTooltips(wrapper);
	}

	onClose(): void {
		this.disposeTooltips();
		this.disposeTooltips = () => {};
		this.contentEl.empty();
	}
}

/**
 * Shows `note` / `link` content on hover via a custom tooltip element.
 *
 * CSS `::after` generated content does not paint on SVG `<g>` elements in
 * Chromium, so this is implemented with a real DOM element positioned next to
 * the pointer. The native `<title>` on each item is removed to avoid a
 * duplicate browser tooltip; it is left intact in the serialized SVG used by
 * the Copy SVG / standalone HTML actions.
 *
 * Shared between the inline preview and `TdslFullscreenModal`: the modal
 * clones the already-adopted SVG, and its tooltip element/listeners live
 * outside the SVG so they are not carried over by `cloneNode` (#238).
 */
const TOOLTIP_LEAVE_GRACE_MS = 200;

function addItemTooltips(wrapper: HTMLElement): () => void {
	const items = wrapper.querySelectorAll("[data-tdsl-tooltip]");
	if (items.length === 0) return () => {};

	const tooltip = wrapper.createDiv({
		cls: "tdsl-tooltip",
		attr: { role: "tooltip" },
	});

	// Escape closes it wherever focus is, not only on an item (#360).
	const escapeKey = createEscapeListener(
		wrapper.ownerDocument,
		() => wrapper.isConnected,
		() => tip.dismiss(),
	);

	// One state per wrapper: the tooltip element is shared by every item (#349).
	// The grace period lets the pointer cross the gap onto the tooltip body (#364).
	const tip = createTooltipVisibility<Element>(
		(target) => {
			if (!target) {
				tooltip.removeClass("tdsl-tooltip-visible");
				escapeKey.detach();
				return;
			}
			const text = target.item.getAttribute("data-tdsl-tooltip");
			if (!text) return;
			tooltip.setText(text);
			tooltip.addClass("tdsl-tooltip-visible");
			escapeKey.attach();
			if (target.source === "focus") {
				// No pointer to follow: anchor below the focused item instead.
				const itemRect = target.item.getBoundingClientRect();
				placeTooltip(tooltip, wrapper, itemRect, 0, 4);
			}
		},
		{ graceMs: TOOLTIP_LEAVE_GRACE_MS },
	);

	tooltip.addEventListener("pointerenter", () => tip.setTooltipHover(true));
	tooltip.addEventListener("pointerleave", () => tip.setTooltipHover(false));

	for (const item of Array.from(items)) {
		item.querySelector("title")?.remove();

		item.addEventListener("pointerenter", () => tip.setPointer(item, true));
		item.addEventListener("focus", () => tip.setFocus(item, true));
		item.addEventListener("blur", () => tip.setFocus(item, false));
		item.addEventListener("pointermove", (ev) => {
			const { clientX, clientY } = ev as PointerEvent;
			const pointer = new DOMRect(clientX, clientY);
			placeTooltip(tooltip, wrapper, pointer, 12, 12);
		});
		item.addEventListener("pointerleave", () => tip.setPointer(item, false));
	}

	// Teardown while open must not wait for the next keydown (#366).
	return () => tip.dismiss();
}

const ZOOM_WHEEL_FACTOR = 1.15;

/**
 * Wires wheel-zoom, drag-pan, and double-click-reset onto a rendered timeline
 * SVG by rewriting its `viewBox` attribute — no re-render involved.
 *
 * Silently does nothing if the SVG has no (or an unparsable) `viewBox`; every
 * diagram the renderer emits has one, but this guards against a malformed
 * response instead of throwing out of a render path.
 */
function setupPanZoom(wrapper: HTMLElement, svg: SVGSVGElement): void {
	const currentAttr = svg.getAttribute("viewBox") ?? "";
	const initial = parseViewBox(currentAttr);
	if (!initial) return;

	wrapper.addClass("tdsl-pannable"); // gates grab cursor / touch-action (#312)
	// Remembers the viewBox as first rendered (the "whole diagram" bounds) in a
	// data attribute, separate from the live `viewBox` attribute that pan/zoom
	// keeps rewriting. `cloneNode(true)` copies data-* attributes, so when the
	// fullscreen modal clones an already-zoomed inline SVG (#237), the clone's
	// pan/zoom re-derives the same full bounds instead of freezing whatever
	// zoom level the inline view happened to be at.
	if (!svg.dataset.tdslFullViewBox) svg.dataset.tdslFullViewBox = currentAttr;
	const original = parseViewBox(svg.dataset.tdslFullViewBox) ?? initial;

	let current: ViewBox = initial;
	const apply = (next: ViewBox) => {
		current = next;
		svg.setAttribute("viewBox", formatViewBox(next));
	};

	svg.addEventListener(
		"wheel",
		(ev) => {
			// Horizontal-dominant input is not a zoom (#358, #698); covers deltaY 0.
			if (ev.deltaY === 0 || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
			const focus = viewBoxPointFromClient(
				svg.getBoundingClientRect(),
				current,
				ev,
			);
			if (!focus) return; // zero-sized / non-finite: keep state (#317)
			const factor = ev.deltaY < 0 ? ZOOM_WHEEL_FACTOR : 1 / ZOOM_WHEEL_FACTOR;
			const next = zoomViewBox(current, original, factor, focus);
			if (next === current) return; // at a zoom limit: let the note scroll (#612)
			ev.preventDefault();
			apply(next);
		},
		{ passive: false },
	);

	let dragging = false;
	let activePointerId = -1;
	let lastClientX = 0;
	let lastClientY = 0;

	svg.addEventListener("pointerdown", (ev) => {
		if (ev.button !== 0 || dragging) return;
		dragging = true;
		activePointerId = ev.pointerId;
		lastClientX = ev.clientX;
		lastClientY = ev.clientY;
		svg.setPointerCapture(ev.pointerId);
		wrapper.addClass("tdsl-panning");
	});

	svg.addEventListener("pointermove", (ev) => {
		if (!dragging || ev.pointerId !== activePointerId) return;
		const rect = contentRect(svg.getBoundingClientRect(), current);
		const deltaPx = {
			x: ev.clientX - lastClientX,
			y: ev.clientY - lastClientY,
		};
		lastClientX = ev.clientX;
		lastClientY = ev.clientY;
		apply(
			panViewBox(current, original, deltaPx, {
				width: rect.width,
				height: rect.height,
			}),
		);
	});

	const endDrag = (ev: PointerEvent) => {
		if (!dragging || ev.pointerId !== activePointerId) return;
		dragging = false;
		activePointerId = -1;
		// lostpointercapture fires after the capture is already gone.
		if (svg.hasPointerCapture?.(ev.pointerId)) {
			svg.releasePointerCapture(ev.pointerId);
		}
		wrapper.removeClass("tdsl-panning");
	};
	svg.addEventListener("pointerup", endDrag);
	svg.addEventListener("pointercancel", endDrag);
	svg.addEventListener("lostpointercapture", endDrag);

	svg.addEventListener("dblclick", () => {
		apply(resetViewBox(original));
	});

	// Keys act only while the diagram itself has focus: on a focused item they
	// stay native, so its tooltip is not left behind by a moving view (#752).
	svg.setAttribute("tabindex", "0");
	svg.addEventListener("keydown", (ev) => {
		if (ev.target !== svg || ev.ctrlKey || ev.metaKey || ev.altKey) return;
		const next = viewBoxForKey(current, original, ev.key);
		if (!next) return; // unhandled or at a limit: let the note scroll
		ev.preventDefault();
		apply(next);
	});
}

export default class TimelineDslPlugin extends Plugin {
	settings: TdslSettings = DEFAULT_SETTINGS;
	// Kept so onunload() can cancel the tab's pending debounced saves.
	private settingTab: TdslSettingTab | null = null;
	// Set when loadData() rejected: saving would overwrite the stored settings.
	private settingsLoadFailed = false;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.settingTab = new TdslSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
		this.registerMarkdownCodeBlockProcessor("tdsl", (_source, el, ctx) => {
			ctx.addChild(new TdslPreview(el, _source, this.settings, this.app, ctx));
		});
		// Colours tdsl blocks in the editor (Live Preview + Source mode); the
		// read-view processor above has no effect on the editor itself.
		this.registerEditorExtension(tdslEditorHighlight);

		this.addCommand({
			id: "format-tdsl-block",
			name: "Format current tdsl block",
			editorCallback: async (editor: Editor) => {
				try {
					await ensureWasm();
				} catch (e) {
					logError("renderer initialization (format)", e);
					new Notice("Timeline DSL: Could not initialize the renderer.");
					return;
				}
				formatCurrentBlock(editor);
			},
		});

		this.addCommand({
			id: "lint-fix-tdsl-block",
			name: "Fix lint issues in current tdsl block",
			editorCallback: async (editor: Editor) => {
				try {
					await ensureWasm();
				} catch (e) {
					logError("renderer initialization (lint fix)", e);
					new Notice("Timeline DSL: Could not initialize the renderer.");
					return;
				}
				lintFixCurrentBlock(editor);
			},
		});

		this.addCommand({
			id: "insert-timeline-template",
			name: "Insert timeline template",
			// No ensureWasm(): this only writes text into the note. The block
			// renders (and initialises WASM) through the code-block processor.
			editorCallback: (editor: Editor) => {
				new TemplateSuggestModal(this.app, editor).open();
			},
		});
	}

	onunload(): void {
		// A keystroke in the settings tab arms a 400ms timer; without this the
		// timer can still fire after the plugin is disabled and call saveData()
		// / iterateAllLeaves() on a dead plugin instance. Pending edits are
		// dropped rather than flushed: writing settings during teardown is the
		// worse failure mode, and closing the tab (hide()) already flushes them.
		this.settingTab?.cancelPendingSaves();
		this.settingTab = null;
	}

	async loadSettings(): Promise<void> {
		try {
			this.settings = sanitizeSettings(await this.loadData());
		} catch (e) {
			this.settingsLoadFailed = true;
			this.settings = sanitizeSettings(null);
			logError("load settings", e);
			new Notice("Timeline DSL: Could not load settings. Using defaults.");
		}
	}

	// data.json changed outside Obsidian (sync etc.): reload, never write (#700).
	async onExternalSettingsChange(): Promise<void> {
		// A pending debounced save must not overwrite the new file while it loads.
		this.settingTab?.cancelPendingSaves();
		try {
			const data = await this.loadData();
			if (data === null || data === undefined) return;
			this.settings = sanitizeSettings(data);
		} catch (e) {
			// Keep the previous settings, and leave the unreadable file alone.
			this.settingsLoadFailed = true;
			logError("reload settings", e);
			new Notice("Timeline DSL: Could not reload settings.");
			return;
		}
		this.settingsLoadFailed = false;
		this.settingTab?.cancelPendingSaves(); // Armed while loading.
		this.settingTab?.refresh();
		this.rerenderPreviews();
	}

	async saveSettings(): Promise<void> {
		if (this.settingsLoadFailed) {
			// Changes still apply to this session; only persisting them is skipped.
			new Notice(
				"Timeline DSL: Settings were not saved, to keep the stored ones. Reload the plugin to retry.",
			);
		} else {
			try {
				await this.saveData(this.settings);
			} catch (e) {
				// The in-memory change stays in effect, so still re-render below.
				logError("save settings", e);
				new Notice("Timeline DSL: Could not save settings.");
			}
		}
		this.rerenderPreviews();
	}

	// Re-render all open Markdown previews so new settings take effect without
	// reopening the note. Tracked so a previewMode API removal (private Obsidian
	// API) surfaces instead of silently leaving previews stale — see issue #276.
	private rerenderPreviews(): void {
		let markdownLeafCount = 0;
		let rerenderedCount = 0;
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view.getViewType() !== "markdown") return;
			markdownLeafCount++;
			if (rerenderMarkdownPreviewView(leaf.view)) rerenderedCount++;
		});
		if (rerenderedCount < markdownLeafCount) {
			console.error(
				"Timeline DSL: could not re-render some Markdown previews (previewMode API unavailable).",
			);
			new Notice(
				"Timeline DSL: some open previews could not refresh automatically. Reopen the note to see the change.",
			);
		}
	}
}

class TdslSettingTab extends PluginSettingTab {
	private readonly plugin: TimelineDslPlugin;
	// Debounces saveSettings() for free-text inputs (scale / lane_height),
	// since it re-renders every open Markdown preview and would otherwise
	// fire on every keystroke. Created once so the timer survives across
	// display() calls (each display() re-renders the tab's DOM).
	private readonly debouncedSave = debounce(() => {
		void this.plugin.saveSettings();
	}, 400);
	// The scale field currently on screen. display() rebuilds the tab's DOM,
	// so the debounce below must look the component up at fire time rather
	// than capture the one that was live when the keystroke happened.
	private scaleInput: TextComponent | null = null;
	private visible = false;
	// The scale field accepts multi-character words (`auto` / `fit`), so its
	// validation must not run per keystroke: typing `f` of `fit` would look
	// invalid and rewrite the field before the word can be finished. Parsing,
	// the correction notice and the save are therefore all deferred until
	// typing stops.
	private readonly debouncedScaleCommit = debounce((raw: string) => {
		const { value, correction } = commitScaleInput(raw);
		this.plugin.settings.scale = value;
		// If the raw input could not be interpreted as auto/fit/a positive
		// number, it silently falls back to a default — reflect that in the
		// field so the displayed value never diverges from what was saved.
		if (correction) {
			this.scaleInput?.setValue(correction.fieldValue);
			new Notice(correction.notice);
		}
		// Save through debouncedSave so a pending lane height shares this one save.
		this.debouncedSave();
		this.debouncedSave.flush();
	}, 400);

	constructor(app: App, plugin: TimelineDslPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/**
	 * Drops both pending debounced saves. Called from the plugin's onunload()
	 * so no timer outlives the plugin instance.
	 */
	cancelPendingSaves(): void {
		this.debouncedSave.cancel();
		this.debouncedScaleCommit.cancel();
	}

	/**
	 * Closing the settings tab commits whatever was typed last instead of
	 * waiting out the remaining debounce window — otherwise a value typed and
	 * immediately followed by closing the tab could be applied at a surprising
	 * moment (or not at all, if unload follows).
	 */
	hide(): void {
		this.visible = false;
		this.debouncedScaleCommit.flush(); // First: it saves all pending (#614).
		this.debouncedSave.flush();
		super.hide();
	}

	/** Redraws an open tab after the settings were replaced underneath it. */
	refresh(): void {
		if (this.visible) this.display();
	}

	display(): void {
		const { containerEl } = this;
		this.visible = true;
		containerEl.empty();

		containerEl.createEl("p", {
			text: "These are the defaults. Per-block `//!` directives always take precedence.",
			cls: "setting-item-description",
		});

		new Setting(containerEl)
			.setName("Default theme")
			.setDesc(
				"`auto` follows Obsidian's light/dark mode (rendered via plugin CSS)",
			)
			.addDropdown((d) =>
				d
					.addOptions({
						auto: "Auto (follow app theme)",
						default: "default",
						dark: "dark",
						print: "print",
						pastel: "pastel",
					})
					.setValue(this.plugin.settings.theme)
					.onChange(async (v) => {
						this.plugin.settings.theme = v as TdslSettings["theme"];
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Default grid")
			.setDesc("Density of grid lines")
			.addDropdown((d) =>
				d
					.addOptions({
						none: "none",
						decade: "decade",
						year: "year",
						month: "month",
					})
					.setValue(this.plugin.settings.grid)
					.onChange(async (v) => {
						this.plugin.settings.grid = v as TdslSettings["grid"];
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Default scale")
			.setDesc(
				"`auto` / `fit` / a positive number (px per year). `fit` shrinks to note width (no horizontal scroll).",
			)
			.addText((t) => {
				this.scaleInput = t;
				t.setPlaceholder("auto")
					.setValue(String(this.plugin.settings.scale))
					.onChange((raw) => {
						this.debouncedScaleCommit(raw);
					});
			});

		new Setting(containerEl)
			.setName("Show event labels by default")
			.setDesc("Show labels on event / event_range items")
			.addToggle((tg) =>
				tg.setValue(this.plugin.settings.events).onChange(async (v) => {
					this.plugin.settings.events = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Default orientation")
			.setDesc(
				"Layout direction. Override per block with `//! orientation: …`.",
			)
			.addDropdown((d) =>
				d
					.addOptions({ horizontal: "horizontal", vertical: "vertical" })
					.setValue(this.plugin.settings.orientation)
					.onChange(async (v) => {
						this.plugin.settings.orientation = v as TdslSettings["orientation"];
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Default layout style")
			.setDesc(
				"Renderer layout style. `auto` uses the renderer default. Override per block with `//! layout_style: …`.",
			)
			.addDropdown((d) =>
				d
					.addOptions({
						auto: "auto",
						timeline: "timeline",
						gantt: "gantt",
						"group-bands": "group-bands",
						zigzag: "zigzag",
					})
					.setValue(this.plugin.settings.layoutStyle)
					.onChange(async (v) => {
						this.plugin.settings.layoutStyle = v as TdslSettings["layoutStyle"];
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Show table by default")
			.setDesc("Render the accompanying item-listing table inside the SVG")
			.addToggle((tg) =>
				tg.setValue(this.plugin.settings.table).onChange(async (v) => {
					this.plugin.settings.table = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Show legend by default")
			.setDesc("Render a static legend panel showing lane and tag colours")
			.addToggle((tg) =>
				tg.setValue(this.plugin.settings.legend).onChange(async (v) => {
					this.plugin.settings.legend = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Enable pan/zoom")
			.setDesc(
				"Wheel-zoom, drag-pan, double-click to reset the view, and a Fullscreen button on the preview. Composes with `//! scale: fit` and horizontal scrolling; disable to keep the plain scroll-only behaviour.",
			)
			.addToggle((tg) =>
				tg.setValue(this.plugin.settings.panZoom).onChange(async (v) => {
					this.plugin.settings.panZoom = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Default lane height")
			.setDesc(
				"Positive integer (px). Empty or `0` uses the renderer default (60 px). Override per block with `//! lane_height: N`.",
			)
			.addText((t) =>
				t
					.setPlaceholder("0")
					.setValue(
						this.plugin.settings.laneHeight > 0
							? String(this.plugin.settings.laneHeight)
							: "",
					)
					.onChange((raw) => {
						const parsed = parseLaneHeightSetting(raw);
						this.plugin.settings.laneHeight = parsed;
						this.debouncedSave();
						if (!isRecognizedLaneHeightInput(raw)) {
							t.setValue(parsed > 0 ? String(parsed) : "");
							new Notice(
								`Timeline DSL: "${raw}" is not a valid lane height. Reset to "${
									parsed > 0 ? parsed : "renderer default"
								}".`,
							);
						}
					}),
			);
	}
}

/**
 * Finds the \`\`\`tdsl ... \`\`\` fence surrounding the cursor in `editor` and
 * replaces its body with the output of `format_source`.
 *
 * - Locates the opening \`\`\`tdsl line at or before the cursor and the closing
 *   \`\`\` line after it.
 * - Calls format_source on the body; on parse failure shows a Notice with the
 *   error message and leaves the document unchanged.
 * - Uses Editor.replaceRange so the edit is undoable.
 */
/**
 * Picker for the "Insert timeline template" command.
 *
 * Deliberately thin: the template data and the fenced snippet it inserts live
 * in src/templates.ts as pure functions, because Vitest runs with
 * `environment: "node"` and cannot instantiate an Obsidian modal. Everything
 * worth asserting is therefore testable without booting Obsidian.
 */
class TemplateSuggestModal extends SuggestModal<TimelineTemplate> {
	private readonly editor: Editor;

	constructor(app: App, editor: Editor) {
		super(app);
		this.editor = editor;
		this.setPlaceholder("Pick a timeline template…");
	}

	getSuggestions(query: string): TimelineTemplate[] {
		return filterTemplates(query);
	}

	renderSuggestion(template: TimelineTemplate, el: HTMLElement): void {
		el.createDiv({ text: template.name });
		el.createDiv({
			text: template.description,
			cls: "tdsl-template-suggestion-desc",
		});
	}

	onChooseSuggestion(template: TimelineTemplate): void {
		// replaceRange at the cursor keeps the insert undoable, matching how
		// formatCurrentBlock edits the document.
		const text = renderTemplateInsertion(template, this.editor);
		if (text === null) {
			new Notice(
				"Timeline DSL: the cursor is inside a code block, comment, HTML block or the frontmatter. Move it into the note body and try again.",
			);
			return;
		}
		this.editor.replaceRange(text, this.editor.getCursor());
		new Notice(`✔ Inserted the "${template.name}" template.`);
	}
}

/**
 * Runs `transform` over the body of the tdsl block under the cursor and writes
 * the result back.
 *
 * Shared by the format and lint-fix commands: both locate the same fence, both
 * call a WASM function that throws a string on parse failure, and both must
 * write through Editor.replaceRange so the edit lands on the undo stack.
 *
 * The decision itself — which fence, which failure message, write or skip —
 * lives in `planFenceTransform` (utils.ts) so it can be tested without an
 * Editor. What is left here is the two effects: the Notice and the write.
 *
 * `errorLabel` names the operation in the failure Notice; `onApplied` reports
 * success, and receives whether the transform actually changed anything so a
 * caller can distinguish "fixed" from "nothing to do".
 */
function transformCurrentBlock(
	editor: Editor,
	transform: (body: string) => string,
	errorLabel: string,
	onApplied: (changed: boolean) => void,
): void {
	const lines: string[] = [];
	for (let i = 0; i < editor.lineCount(); i++) {
		lines.push(editor.getLine(i));
	}

	const plan = planFenceTransform(
		lines,
		editor.getCursor().line,
		transform,
		errorLabel,
	);
	if (plan.kind === "error") {
		new Notice(plan.message);
		return;
	}
	if (plan.kind === "noop") {
		onApplied(false);
		return;
	}
	editor.replaceRange(plan.text, plan.from, plan.to);
	onApplied(true);
}

function formatCurrentBlock(editor: Editor): void {
	transformCurrentBlock(editor, format_source, "format", () => {
		new Notice("✔ Formatted the Timeline DSL block.");
	});
}

function lintFixCurrentBlock(editor: Editor): void {
	transformCurrentBlock(editor, lint_fix_source, "lint fix", (changed) => {
		// lint_fix_source returns the source unchanged when nothing is fixable,
		// so tell the user which of the two happened rather than claiming a fix.
		new Notice(
			changed
				? "✔ Fixed lint issues in the Timeline DSL block."
				: "Timeline DSL: No automatically fixable lint issues found.",
		);
	});
}
