import { describe, expect, it } from "vitest";
// Vite's `?raw` gives the file's own text without pulling Node's fs types into
// the project (this repo deliberately keeps `types` free of "node", so plugin
// source cannot reach for Node APIs by accident).
import mainSource from "./main.ts?raw";

/**
 * `src/main.ts` is excluded from coverage (`vitest.config.ts`): it is the
 * Obsidian `Plugin` entry point, and every line of it is lifecycle and DOM
 * wiring that a unit test cannot reach without simulating the host app. #188
 * weighed the alternatives and kept the exclusion.
 *
 * The cost of that decision is that nothing stops main.ts from growing: logic
 * added there is invisible to the coverage gate. #219 moved four pure rules out
 * of it (`filterTemplates`, `planFenceTransform`, `populateRenderOptions`,
 * `applyRootAccessibility`), and this budget is what keeps them from drifting
 * back in.
 *
 * The number is a ratchet: when an extraction shrinks main.ts, lower it to the
 * new size. Raising it means new logic landed in the one file the coverage gate
 * cannot see — do that only with a reason in the PR, and prefer extracting the
 * logic into a testable module instead.
 */
// Raised by 5 (issue #268): saveSettings() wraps this.saveData() in a
// try/catch that surfaces a Notice on failure, matching every other async
// entry point in this file. It cannot be extracted — it needs `this.saveData`
// and `this.app.workspace`, both only available on the live Plugin instance.
// Raised by 10 (issue #270): the format/lint-fix editorCallbacks now wrap
// ensureWasm() in try/catch + Notice, matching every other ensureWasm() call
// site in this file. It cannot be extracted — editorCallback needs the live
// Editor instance and the module-level ensureWasm() closure.
// Raised by 14 (issue #276): saveSettings() now counts Markdown leaves and
// surfaces a console.error + Notice when previewMode is unavailable, instead
// of silently leaving previews stale. It cannot be extracted — it needs
// `this.app.workspace.iterateAllLeaves`, only available on the live Plugin
// instance.
// Raised by 3 (issue #308): TdslPreview.renderDiagram() bails out after the
// ensureWasm() await (and in its catch) when the block was unloaded meanwhile.
// It cannot be extracted — it needs the instance's `unloaded` flag.
// Raised by 1 (issue #312): setupPanZoom() tags the wrapper `tdsl-pannable` so
// styles.css applies grab/touch-action only when pan/zoom is on. It cannot be
// extracted — setupPanZoom() itself lives in main.ts.
// Raised by 6 (issue #328): setupPanZoom() tracks the active pointerId and ends
// the drag on lostpointercapture. It cannot be extracted — the handlers close
// over setupPanZoom()'s local drag state and the SVG element.
// Raised by 17 (issue #343): addItemTooltips() wires focus/blur/Escape so the
// tooltip is reachable by keyboard. The show/hide rule itself lives in
// tooltip-visibility.ts; what remains is DOM listener wiring and anchoring to
// the focused item's rect, which closes over the wrapper and tooltip element.
// Raised by 1 (issue #349): addItemTooltips() now keeps one tooltip state per
// wrapper instead of per item. The ownership rule lives in
// tooltip-visibility.ts; what remains is DOM wiring over the shared tooltip.
// Raised by 1 (issue #358): setupPanZoom()'s wheel handler ignores deltaY === 0
// so horizontal-only input is no longer consumed as a zoom-out. It cannot be
// extracted — the handler closes over setupPanZoom()'s viewBox state.
// Raised by 7 (issue #360): addItemTooltips() wires the document-level Escape
// listener so a hover tooltip closes whatever has focus. The attach/detach and
// self-cleanup rule lives in escape-listener.ts; what remains is hooking it to
// the tooltip's visibility, which closes over the wrapper and tooltip state.
// Raised by 9 (issue #364): addItemTooltips() wires pointerenter/leave on the
// tooltip body and passes the grace period. The hold-over rule lives in
// tooltip-visibility.ts; what remains is DOM listener wiring over the tooltip.
// Raised by 9 (issue #366): addItemTooltips() returns a dispose that
// TdslPreview.onunload() and TdslFullscreenModal.onClose() call, so a tooltip
// open at teardown drops its document listener at once. It cannot be extracted
// — the lifecycle hooks live on the Obsidian classes in main.ts.
// Raised by 6 (issue #374): saveSvgToVault() routes the rendered SVG through
// applyAccessibilityToSvgString(). The rule lives in svg-accessibility.ts; what
// remains is the import and the call site that supplies the title.
// Raised by 4 (issue #380): copyStandaloneHtml() routes the rendered HTML
// through applyAccessibilityToHtmlString(). The rule lives in
// svg-accessibility.ts; what remains is the import and the call site that
// supplies the title.
// Raised by 4 (issue #386): copyPng() and saveSvgToVault() route the rendered
// SVG through embedExportStyles(). The rule lives in export-styles.ts; what
// remains is the import and the two call sites that supply the resolved theme.
// Raised by 12 (issue #388): copySvg() re-renders with the resolved theme and
// routes the SVG through embedExportStyles() and applyAccessibilityToSvgString()
// like saveSvgToVault(), instead of copying the host-CSS-dependent preview SVG.
// The rules live in export-styles.ts / svg-accessibility.ts; what remains is the
// call site that supplies the resolved theme and title.
// Raised by 1 (issue #397): renderDiagram() marks the preview wrapper with the
// resolved explicit theme; the palette itself lives in styles.css.
// Raised by 6 (issue #399): TdslFullscreenModal.onOpen() carries the inline
// wrapper's data-tdsl-theme over to its own wrapper. It reads the source SVG's
// ancestor, so it lives with the Modal lifecycle in main.ts.
// Raised by 1 (issue #403): the sanitizeSettings import for loadSettings();
// the validation logic itself lives in utils.ts.
// Raised by 5 (issue #340): renderStandaloneHtml() swaps in the scaled SVG, since the
// WASM HTML API takes no scale. It shares renderSvg()'s JsRenderOptions
// ownership handling, so it stays in main.ts; the substitution lives in standalone-html.ts.
// Raised by 5 (issue #416): copyStandaloneHtml() routes the HTML through
// embedEventLabelStyle(). The rule lives in standalone-html.ts / export-styles.ts;
// what remains is the import and the call site that supplies the resolved theme.
// Raised by 7 (issue #455): the export commands and ensureWasm() catch sites
// now pass the exception to logError() (src/log-error.ts); each adds one line
// plus the import.
// Raised by 11 (issue #481): copyStandaloneHtml() now surfaces the embed
// helpers' silent fallbacks via createFallbackCollector() (standalone-html.ts),
// logError() and a Notice; renderStandaloneHtml() forwards the callback.
// Raised by 5 (issue #517): ignored `//!` directives are shown as warnings;
// the detection lives in utils.ts (collectIgnoredDirectives), main.ts only
// adds the import and merges them into the warning loop.
// Raised by 3 (issue #545): renderSvg() rejects a non-finite SVG size via
// hasNonFiniteRootSize() (svg-size.ts); main.ts only adds the import and guard.
// Raised by 3 (issue #554): position-less unknown-lane errors get their line
// via attachUnknownLaneLines() (utils.ts); main.ts only adds the import and call.
// Raised by 5 (issue #566): diagnostic jumps land on the reported column via
// resolveEditorColumn() (utils.ts); main.ts only passes col through and calls it.
// Raised by 4 (issue #575): the template picker shows a Notice instead of
// inserting inside a code block; the rule itself is isInsideCodeBlock() (fence.ts).
// Raised by 16 (issue #602): loadSettings() falls back to defaults when
// loadData() rejects and saveSettings() then skips persisting. It cannot be
// extracted — both need the live Plugin instance's loadData/saveData.
// Raised by 2 (issue #612): setupPanZoom()'s wheel handler cancels the event only
// when zoomViewBox() actually changes the view. It cannot be extracted — the
// handler closes over setupPanZoom()'s viewBox state.
// Raised by 1 (issue #698): the same handler's horizontal-input guard gained a
// comment line.
// Raised by 31 (issue #700): onExternalSettingsChange() reloads data.json and the
// settings tab gained refresh(). It cannot be extracted — both need the live
// Plugin/tab instances (loadData, pending debounces, display()).
// Raised by 12 (issue #752): setupPanZoom() makes the SVG focusable and wires
// keydown. The key-to-viewBox rule lives in pan-zoom.ts; what remains is the
// import and the listener that closes over setupPanZoom()'s viewBox state.
const MAIN_TS_LINE_BUDGET = 1417;

describe("src/main.ts size budget", () => {
	const lineCount = mainSource.split("\n").length - 1;

	it("stays within the line budget", () => {
		expect(lineCount).toBeLessThanOrEqual(MAIN_TS_LINE_BUDGET);
	});

	it("keeps the budget tight enough to notice growth", () => {
		// A budget far above the real size stops being a signal. Lower it after
		// an extraction rather than banking the headroom.
		expect(MAIN_TS_LINE_BUDGET - lineCount).toBeLessThanOrEqual(50);
	});
});
