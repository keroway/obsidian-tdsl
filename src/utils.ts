import { findTdslFenceAtCursor } from "./fence";

/**
 * Pure utility functions extracted from main.ts.
 * These have no Obsidian API or WASM dependencies and can be unit-tested directly.
 */

/**
 * Grammar reference shown alongside compile errors.
 *
 * Points at the `/en/` locale: the Starlight site has `root` = Japanese and
 * `en` as a sub-path, and every string this plugin renders is English.
 */
export const SYNTAX_REFERENCE_URL = "https://tdsl.keroway.com/en/docs/grammar/";

export interface Diagnostic {
	severity: string;
	message: string;
	line: number;
	col: number;
}

/**
 * Per-block rendering directives, written as `//! key: value` comment lines.
 * Because `//` is an ordinary DSL comment, these lines are ignored by the
 * compiler and only consumed by the plugin to build render options.
 */
export interface RenderDirectives {
	/**
	 * pixels-per-year passed to the renderer. `0` => the block says `auto`
	 * (beats the setting); `undefined` => not specified.
	 */
	scale?: number;
	/**
	 * `scale: fit` => shrink the SVG to the note width (opt-in to the old
	 * `max-width: 100%` behaviour). Mutually exclusive with a numeric `scale`.
	 */
	fit?: boolean;
	grid?: "none" | "decade" | "year" | "month";
	/** `"auto"` => follow the app theme even when the setting forces one. */
	theme?: "auto" | "default" | "dark" | "print" | "pastel";
	orientation?: "horizontal" | "vertical";
	/** renderer layout style; `"auto"` => renderer default, beating the setting. */
	layout_style?: "auto" | "timeline" | "gantt" | "group-bands" | "zigzag";
	/** show labels next to event / event_range items. */
	events?: boolean;
	/** render the accompanying data table. */
	table?: boolean;
	/** render a static legend panel showing lane and tag colors. */
	legend?: boolean;
	/** vertical pixels per lane; positive integer only. 0 or undefined => renderer default. */
	lane_height?: number;
}

/**
 * Blanks out `/* ... *\/` block comments (replacing their content with spaces,
 * keeping newlines) so line-based scans never see commented-out DSL text as
 * live. Mirrors the tokenizer state machine in `tdsl-language.ts`: a string
 * literal suspends block-comment detection (a title containing `/*` must not
 * start one) and a `//` line comment is copied through unchanged so `//!`
 * directive lines outside a block comment keep working (#263).
 *
 * With `blankStrings`, string literal contents are blanked the same way (quotes
 * and newlines kept) so a `//!` line inside a multi-line string is not seen as
 * a directive (#310).
 */
function stripBlockComments(source: string, blankStrings = false): string {
	let out = "";
	let i = 0;
	let inString = false;
	let inBlockComment = false;
	while (i < source.length) {
		const c = source[i];
		if (inBlockComment) {
			if (c === "*" && source[i + 1] === "/") {
				out += "  ";
				i += 2;
				inBlockComment = false;
				continue;
			}
			out += c === "\n" ? "\n" : " ";
			i++;
			continue;
		}
		if (inString) {
			if (c === "\\" && i + 1 < source.length) {
				const pair = source[i] + source[i + 1];
				out += blankStrings ? pair.replace(/[^\n]/g, " ") : pair;
				i += 2;
				continue;
			}
			if (c === '"') {
				inString = false;
				out += c;
			} else {
				out += blankStrings && c !== "\n" ? " " : c;
			}
			i++;
			continue;
		}
		if (c === '"') {
			inString = true;
			out += c;
			i++;
			continue;
		}
		if (c === "/" && source[i + 1] === "/") {
			while (i < source.length && source[i] !== "\n") {
				out += source[i];
				i++;
			}
			continue;
		}
		if (c === "/" && source[i + 1] === "*") {
			inBlockComment = true;
			out += "  ";
			i += 2;
			continue;
		}
		out += c;
		i++;
	}
	return out;
}

/**
 * Text that both directive scans run their line-anchored regexes on. The `m`
 * flag also treats U+2028 / U+2029 and a lone CR as line breaks, but the
 * comment scan and the compiler do not, so a `//!` after one inside a line
 * comment must stay part of that comment (#576, #603). The CR of a CRLF pair
 * is kept. One-for-one replacement keeps offsets intact.
 */
function directiveScanText(source: string): string {
	return stripBlockComments(source, true).replace(NON_LF_BREAKS, " ");
}

/** U+2028, U+2029, and a CR that is not followed by LF. */
const NON_LF_BREAKS = new RegExp(
	`[${String.fromCharCode(0x2028, 0x2029)}]|\\r(?!\\n)`,
	"g",
);

const BOOL_TRUE = new Set(["on", "true", "yes", "1"]);
const BOOL_FALSE = new Set(["off", "false", "no", "0"]);
const GRID_VALUES = new Set(["none", "decade", "year", "month"]);
const THEME_VALUES = new Set(["auto", "default", "dark", "print", "pastel"]);
const ORIENTATION_VALUES = new Set(["horizontal", "vertical"]);
const LAYOUT_STYLE_VALUES = new Set([
	"auto",
	"timeline",
	"gantt",
	"group-bands",
	"zigzag",
]);

/**
 * Extracts `//! key: value` directive comments from the source.
 * Unknown keys and out-of-range values are ignored so a typo never breaks rendering.
 */
export function parseRenderDirectives(source: string): RenderDirectives {
	const out: RenderDirectives = {};
	const scanned = directiveScanText(source);
	// Horizontal whitespace only: `\s` would let an empty value swallow the next line.
	const re = /^[ \t]*\/\/![ \t]*([a-z_]+)[ \t]*:[ \t]*(.+?)[ \t]*$/gim;
	let m: RegExpExecArray | null;
	// biome-ignore lint/suspicious/noAssignInExpressions: idiomatic RegExp.exec loop
	while ((m = re.exec(scanned)) !== null) {
		const key = m[1].toLowerCase();
		const raw = m[2].trim();
		const val = raw.toLowerCase();
		switch (key) {
			case "scale": {
				if (val === "fit") {
					out.fit = true;
					out.scale = undefined;
					break;
				}
				if (val === "auto") {
					out.fit = false;
					out.scale = 0;
					break;
				}
				const n = Number(raw);
				if (Number.isFinite(n) && n > 0) {
					out.scale = n;
					out.fit = false;
				}
				break;
			}
			case "grid":
				if (GRID_VALUES.has(val)) out.grid = val as RenderDirectives["grid"];
				break;
			case "theme":
				if (THEME_VALUES.has(val)) out.theme = val as RenderDirectives["theme"];
				break;
			case "orientation":
				if (ORIENTATION_VALUES.has(val))
					out.orientation = val as RenderDirectives["orientation"];
				break;
			case "layout_style":
				if (LAYOUT_STYLE_VALUES.has(val))
					out.layout_style = val as RenderDirectives["layout_style"];
				break;
			case "events":
				if (BOOL_TRUE.has(val)) out.events = true;
				else if (BOOL_FALSE.has(val)) out.events = false;
				break;
			case "table":
				if (BOOL_TRUE.has(val)) out.table = true;
				else if (BOOL_FALSE.has(val)) out.table = false;
				break;
			case "legend":
				if (BOOL_TRUE.has(val)) out.legend = true;
				else if (BOOL_FALSE.has(val)) out.legend = false;
				break;
			case "lane_height": {
				// 空白だけの値は未指定扱い（Number("") === 0 で設定値を上書きしない）。
				if (raw === "") break;
				const n = Number(raw);
				if (Number.isFinite(n) && n >= 0) out.lane_height = Math.floor(n);
				break;
			}
		}
	}
	return out;
}

const KNOWN_DIRECTIVE_KEYS = new Set([
	"scale",
	"grid",
	"theme",
	"orientation",
	"layout_style",
	"events",
	"table",
	"legend",
	"lane_height",
]);

/**
 * 1-based column in code points of the char at `lineStart + offset`, measured
 * on the original `source` (comment blanking keeps UTF-16 offsets, but the
 * renderer and `resolveEditorColumn` count code points, #569).
 */
function codePointColumn(
	source: string,
	lineStart: number,
	offset: number,
): number {
	return Array.from(source.slice(lineStart, lineStart + offset)).length + 1;
}

/**
 * Finds `//!` directive lines that `parseRenderDirectives` ignores (unknown key
 * or invalid value) and returns them as warning diagnostics (1-based `line`),
 * so a typo such as `//! theme: darkk` is surfaced instead of silently
 * falling back to the default look (#517). Pure: rendering is unaffected.
 */
export function collectIgnoredDirectives(source: string): Diagnostic[] {
	const out: Diagnostic[] = [];
	const scanned = directiveScanText(source);
	const re = /^[ \t]*\/\/![ \t]*([^\s:]+)[ \t]*:[ \t]*(.*?)[ \t]*$/gim;
	let m: RegExpExecArray | null;
	// biome-ignore lint/suspicious/noAssignInExpressions: idiomatic RegExp.exec loop
	while ((m = re.exec(scanned)) !== null) {
		const key = m[1].toLowerCase();
		const raw = m[2].trim();
		const line = scanned.slice(0, m.index).split("\n").length;
		const col = codePointColumn(source, m.index, m[0].indexOf("//!"));
		let message: string | null = null;
		if (!KNOWN_DIRECTIVE_KEYS.has(key)) {
			message = `Unknown directive \`${key}\` was ignored.`;
		} else if (raw === "") {
			message = `Directive \`${key}\` has no value and was ignored.`;
		} else if (key === "lane_height") {
			const n = Number(raw);
			if (!Number.isFinite(n) || n < 0) {
				message = `Invalid value \`${raw}\` for \`lane_height\` was ignored (expected a positive integer).`;
			} else if (!Number.isInteger(n)) {
				message = `\`lane_height: ${raw}\` is not an integer and was rounded down to ${Math.floor(n)}.`;
			}
		} else if (
			Object.keys(parseRenderDirectives(`//! ${key}: ${raw}`)).length === 0
		) {
			message = `Invalid value \`${raw}\` for \`${key}\` was ignored.`;
		}
		if (message) out.push({ severity: "warning", message, line, col });
	}
	// 既知キーの直後にコロンが無い行（`//! theme = dark` / `//! theme dark`）。
	const noColon =
		/^[ \t]*\/\/![ \t]*(?![^\s:]*[ \t]*:)([a-z][a-z0-9_-]*)(?![a-z0-9_-])(?![ \t]*:).*$/gim;
	// biome-ignore lint/suspicious/noAssignInExpressions: idiomatic RegExp.exec loop
	while ((m = noColon.exec(scanned)) !== null) {
		const key = m[1].toLowerCase();
		if (!KNOWN_DIRECTIVE_KEYS.has(key)) continue;
		out.push({
			severity: "warning",
			message: `Directive \`${key}\` is missing \`:\` and was ignored (expected \`//! ${key}: <value>\`).`,
			line: scanned.slice(0, m.index).split("\n").length,
			col: codePointColumn(source, m.index, m[0].indexOf("//!")),
		});
	}
	out.sort((a, b) => a.line - b.line);
	return out;
}

/**
 * Plugin-level defaults, configured in the settings tab and persisted via
 * `Plugin.loadData()` / `saveData()`. Per-block `//!` directives always win
 * over these.
 */
export interface TdslSettings {
	/** `"auto"` => do not force a renderer theme (let plugin CSS drive light/dark). */
	theme: "auto" | "default" | "dark" | "print" | "pastel";
	grid: "none" | "decade" | "year" | "month";
	/** `"auto"` => renderer auto scale; `"fit"` => shrink to note width; number => px/year. */
	scale: "auto" | "fit" | number;
	events: boolean;
	orientation: "horizontal" | "vertical";
	/** Default renderer layout style. `"auto"` leaves it to the renderer. */
	layoutStyle: "auto" | "timeline" | "gantt" | "group-bands" | "zigzag";
	/** Render the accompanying item-listing table inside the SVG. */
	table: boolean;
	/** Render a static legend panel showing lane and tag colours. */
	legend: boolean;
	/** Default vertical pixels per lane (positive integer). 0 => renderer default (60 px). */
	laneHeight: number;
	/**
	 * Wheel-zoom / drag-pan / fullscreen on the preview (client-side viewBox
	 * rewrite, not a WASM render option). Composes with `scale: fit` and the
	 * default horizontal-scroll display without conflict — both just control
	 * how the SVG's CSS box is sized, while pan/zoom rewrites its `viewBox`
	 * independently. This toggle exists as an opt-out for users who prefer the
	 * plain scroll-only behaviour.
	 */
	panZoom: boolean;
}

export const DEFAULT_SETTINGS: TdslSettings = {
	theme: "auto",
	grid: "none",
	scale: "auto",
	events: false,
	orientation: "horizontal",
	layoutStyle: "auto",
	table: false,
	legend: false,
	laneHeight: 0,
	panZoom: true,
};

function pickEnum<T extends string>(
	raw: unknown,
	allowed: readonly T[],
	fallback: T,
): T {
	return typeof raw === "string" && (allowed as readonly string[]).includes(raw)
		? (raw as T)
		: fallback;
}

function pickBool(raw: unknown, fallback: boolean): boolean {
	return typeof raw === "boolean" ? raw : fallback;
}

/**
 * Restore persisted settings (`Plugin.loadData()`) defensively. Each field is
 * validated by type/range; invalid or missing fields fall back to
 * `DEFAULT_SETTINGS` individually so legacy data with absent keys keeps working.
 */
export function sanitizeSettings(raw: unknown): TdslSettings {
	const d = DEFAULT_SETTINGS;
	const o: Record<string, unknown> =
		typeof raw === "object" && raw !== null && !Array.isArray(raw)
			? (raw as Record<string, unknown>)
			: {};
	let scale: TdslSettings["scale"] = d.scale;
	if (o.scale === "auto" || o.scale === "fit") scale = o.scale;
	else if (
		typeof o.scale === "number" &&
		Number.isFinite(o.scale) &&
		o.scale > 0
	)
		scale = o.scale;
	const lh = o.laneHeight;
	return {
		theme: pickEnum(
			o.theme,
			["auto", "default", "dark", "print", "pastel"],
			d.theme,
		),
		grid: pickEnum(o.grid, ["none", "decade", "year", "month"], d.grid),
		scale,
		events: pickBool(o.events, d.events),
		orientation: pickEnum(
			o.orientation,
			["horizontal", "vertical"],
			d.orientation,
		),
		layoutStyle: pickEnum(
			o.layoutStyle,
			["auto", "timeline", "gantt", "group-bands", "zigzag"],
			d.layoutStyle,
		),
		table: pickBool(o.table, d.table),
		legend: pickBool(o.legend, d.legend),
		laneHeight:
			typeof lh === "number" && Number.isInteger(lh) && lh >= 0
				? lh
				: d.laneHeight,
		panZoom: pickBool(o.panZoom, d.panZoom),
	};
}

/**
 * Effective render parameters after merging per-block directives with the
 * plugin settings. Consumed by main.ts to build `JsRenderOptions` + the scale
 * argument + the `tdsl-fit` class.
 */
export interface ResolvedRender {
	/** pixels-per-year for the renderer; `0` = auto. */
	scale: number;
	/** shrink-to-note-width (CSS), renderer still uses auto scale. */
	fit: boolean;
	grid?: "none" | "decade" | "year" | "month";
	theme?: "default" | "dark" | "print" | "pastel";
	orientation?: "horizontal" | "vertical";
	layout_style?: "timeline" | "gantt" | "group-bands" | "zigzag";
	events?: boolean;
	table?: boolean;
	legend?: boolean;
	/** vertical pixels per lane; 0 => renderer default. */
	laneHeight: number;
}

/**
 * Merges per-block directives over plugin settings (directive > setting > built-in).
 * Pure function — no Obsidian/WASM dependency — so the precedence rules are unit-testable.
 */
export function resolveRenderOptions(
	directives: RenderDirectives,
	settings: TdslSettings = DEFAULT_SETTINGS,
): ResolvedRender {
	const resolved: ResolvedRender = { scale: 0, fit: false, laneHeight: 0 };

	// scale / fit: directive wins; else fall back to the settings default.
	if (directives.fit) {
		resolved.fit = true;
	} else if (directives.scale !== undefined) {
		resolved.scale = directives.scale;
	} else if (settings.scale === "fit") {
		resolved.fit = true;
	} else if (typeof settings.scale === "number") {
		resolved.scale = settings.scale;
	}

	// grid: directive wins; else the settings default ("none" is a valid renderer value).
	resolved.grid = directives.grid ?? settings.grid;

	// theme: directive wins over the setting; "auto" from either side leaves it unset.
	const theme = directives.theme ?? settings.theme;
	if (theme !== "auto") resolved.theme = theme;

	// events: directive wins; else the settings default.
	resolved.events = directives.events ?? settings.events;

	// orientation / layout_style / table / legend: directive wins; else the settings default.
	resolved.orientation = directives.orientation ?? settings.orientation;
	const layoutStyle = directives.layout_style ?? settings.layoutStyle;
	resolved.layout_style = layoutStyle === "auto" ? undefined : layoutStyle;
	resolved.table = directives.table ?? settings.table;
	resolved.legend = directives.legend ?? settings.legend;

	// lane_height: directive wins; else the settings default (0 = renderer auto).
	// An explicit `0` in the block selects the renderer default even when the setting is positive.
	if (directives.lane_height !== undefined) {
		resolved.laneHeight = directives.lane_height;
	} else if (settings.laneHeight > 0) {
		resolved.laneHeight = settings.laneHeight;
	} else {
		resolved.laneHeight = 0;
	}

	return resolved;
}

/** Returns true when the source contains an `import wikidata` block. */
export function hasWikidataImport(source: string): boolean {
	// 行頭に限らず、同一行の `timeline "T" {} import wikidata {}` も対象にする（#535）。
	// 文字列・ブロックコメントは空白化済み、行コメントもここで空白化してから探す。
	const blanked = stripBlockComments(source, true).replace(/\/\/[^\n]*/g, (s) =>
		" ".repeat(s.length),
	);
	// 後読みは iOS 16.4 未満で読み込めなくなるため、直前の1文字を一致に含める（#748）。
	return /(^|[^\w$])import\s+wikidata\b/.test(blanked);
}

const WIKIDATA_NOTICE =
	"`import wikidata` is not executed inside Obsidian. Only static items are shown.";
/** Start of the renderer's "Wikidata fetch is not run in the browser" info. */
const WIKIDATA_INFO_PREFIX = "Wikidata fetch はブラウザ環境では実行されません";

/**
 * Merges the renderer's Wikidata info with the plugin's own notice so each
 * import is reported once (#613). The renderer's line position is kept; the
 * position-less fallback is used only when it reported none.
 */
export function splitWikidataNotices(
	source: string,
	infos: Diagnostic[],
): { wikidata: Diagnostic[]; others: Diagnostic[] } {
	const wikidata: Diagnostic[] = [];
	const others: Diagnostic[] = [];
	for (const d of infos) {
		if (d.message.startsWith(WIKIDATA_INFO_PREFIX)) {
			wikidata.push({ ...d, message: WIKIDATA_NOTICE });
		} else {
			others.push(d);
		}
	}
	if (wikidata.length === 0 && hasWikidataImport(source)) {
		wikidata.push({
			severity: "info",
			message: WIKIDATA_NOTICE,
			line: 0,
			col: 0,
		});
	}
	return { wikidata, others };
}

/** Extracts the timeline title from a `timeline "..."` line, or null. */
export function extractTimelineTitle(source: string): string | null {
	// 本体は「エスケープ以外の文字」か「バックスラッシュ + 任意の1文字」の繰り返し。
	// `\"` を閉じ引用符と取り違えない（#370）。
	// WASM は実改行を含む複数行タイトルも受理するので改行も本体に含め（#376）、
	// アクセシビリティ名向けに連続する空白・改行は1個のスペースへ畳む。
	// 行頭に限らず（同一行の `import wikidata {} timeline "..."` も受理される）、
	// 文字列・行コメント・ブロックコメントの外にある宣言だけを対象にする。
	// 文字列とブロックコメントを空白化しても文字数は変わらないので、空白化した
	// 側で見つけた位置を、文字列が残っている側へそのまま持ち込める。
	const noStrings = stripBlockComments(source, true);
	const blanked = noStrings.replace(/\/\/[^\n]*/g, (s) => " ".repeat(s.length));
	// 行コメントの範囲は文字列を空白化した側でだけ正しく求まる（文字列内の `//` を
	// 巻き込まない）。同じ範囲を `live` でも空白化し、キーワードと引用符の間に挟まった
	// コメントを再マッチ時に読み飛ばせるようにする（#487）。
	const live = stripBlockComments(source)
		.split("")
		.map((ch, i) => (blanked[i] === " " && noStrings[i] !== " " ? " " : ch))
		.join("");
	const decl = /(^|[^\w$])timeline\s*"/.exec(blanked);
	if (!decl) return null;
	// 一致には直前の1文字が含まれうるので、`timeline` の位置へ補正する。
	const start = decl.index + decl[1].length;
	const re = /timeline\s*"((?:[^"\\]|\\[\s\S])*)"/y;
	re.lastIndex = start;
	const m = re.exec(live);
	if (!m) return null;
	const declared = normalizeTitle(m[1]);

	// 宣言直後の `{ ... }` 本体の直下（深さ1）にある `title "..."` プロパティは、
	// レンダラーがページタイトル・表示名に使う値なので宣言名より優先する（#427）。
	// 空白化済みの `blanked` で深さと位置を求め、文字列が残る `live` から読む。
	const open = blanked.indexOf("{", start + m[0].length);
	if (open !== -1 && /^\s*$/.test(blanked.slice(start + m[0].length, open))) {
		const prop = /title\s*"/y;
		let depth = 0;
		let last: string | null = null;
		let specified = false;
		for (let i = open; i < blanked.length; i++) {
			const c = blanked[i];
			if (c === "{") depth++;
			else if (c === "}") {
				depth--;
				if (depth === 0) break;
			} else if (depth === 1 && c === "t" && !/[\w$]/.test(blanked[i - 1])) {
				prop.lastIndex = i;
				if (prop.test(blanked)) {
					const pm = /title\s*"((?:[^"\\]|\\[\s\S])*)"/y;
					pm.lastIndex = i;
					const pt = pm.exec(live);
					// 複数指定ではレンダラーが最後の指定を採用するので走査を続ける（#431）。
					// 最後の指定が空でも以前の値は再利用しない（#470）。
					if (pt) {
						last = normalizeTitle(pt[1]);
						specified = true;
					}
				}
			}
		}
		// レンダラーは空 title を採用し見出しを空にするので、宣言名にも戻さず
		// 呼び出し側の汎用ラベルへ委ねる（#470）。
		if (specified) return last;
	}
	return declared;
}

function normalizeTitle(raw: string): string | null {
	const title = raw
		.replace(/\\(["\\])/g, "$1")
		.replace(/\s+/g, " ")
		.trim();
	return title || null;
}

/**
 * Lightweight estimate of item count, used to decide whether a diagram is
 * large enough to guard behind a render confirmation (see
 * `exceedsLargeDiagramThreshold`). Counts `span` / `event` / `event_range`
 * keyword occurrences via a single regex pass — `event_range` is tried
 * before `event` in the alternation so it is consumed whole and not
 * double-counted as a plain `event`.
 *
 * This is deliberately a rough count, not a parse. Strings, block comments and
 * line comments are blanked first so a keyword inside them is not counted
 * (#540); a keyword used as a bare identifier can still over-count, which is
 * acceptable at the "very large diagram" order of magnitude.
 */
export function estimateItemCount(source: string): number {
	const blanked = stripBlockComments(source, true).replace(/\/\/[^\n]*/g, (s) =>
		" ".repeat(s.length),
	);
	// ハイフン付き識別子（`main-span` など）は分割せず、1語として除外する（#543）。
	// ID 全体がキーワードと同名のレーン（`as span` / `event span 1 ...`）は、
	// 直前の語が `as` か項目キーワードなので計上しない（#559）。
	// 線形1パスでトークン化し、直前トークンを覚えておく（後方 lookbehind の \s+ は避ける）。
	const keywords = new Set(["event_range", "event", "span"]);
	// `{ }` の中は項目プロパティの値（`origin span;` など）なので数えない（#561）。
	let count = 0;
	let prev = "";
	let depth = 0;
	for (const [token] of blanked.matchAll(/[\w$-]+|[;{}]/g)) {
		if (token === "{") depth++;
		else if (token === "}") depth = Math.max(0, depth - 1);
		else if (
			depth === 0 &&
			keywords.has(token) &&
			prev !== "as" &&
			!keywords.has(prev)
		)
			count++;
		prev = token;
	}
	return count;
}

/**
 * Threshold (estimated declared items) above which a diagram is guarded
 * behind a "Render diagram" confirmation instead of rendering immediately.
 *
 * Each item contributes several SVG nodes (a band/marker shape, a label
 * `<text>`, a `<title>`, a transparent hit-area, plus stems/dots for event
 * items), so 500 items works out to roughly 2000-2500 DOM nodes produced by
 * a single WASM render + `DOMParser` parse + `adoptNode` call — comfortably
 * past the point where a slower device can start to notice a stutter while
 * the note is open. Typical historical timelines (dozens to a few hundred
 * items, per the README's `range 794..1868` example) stay well under this.
 */
export const LARGE_DIAGRAM_ITEM_THRESHOLD = 500;

/** Whether `source` is large enough to guard behind a render confirmation. */
export function exceedsLargeDiagramThreshold(source: string): boolean {
	return estimateItemCount(source) > LARGE_DIAGRAM_ITEM_THRESHOLD;
}

/**
 * Resolves a vault path for `<baseName>.<extension>` in `folder`, appending
 * `-2`, `-3`, ... until `exists` reports no conflict. Never overwrites an
 * existing file — matches the "Save as file" action's documented behavior
 * (see #156's accepted resolution policy).
 *
 * `exists` is injected (checked against `Vault.getAbstractFileByPath` in
 * production) so this stays a pure, vault-independent function to unit test.
 */
export function resolveUniqueVaultPath(
	folder: string,
	baseName: string,
	extension: string,
	exists: (path: string) => boolean,
): string {
	const pathFor = (name: string) =>
		folder ? `${folder}/${name}.${extension}` : `${name}.${extension}`;

	let candidate = pathFor(baseName);
	for (let suffix = 2; exists(candidate); suffix++) {
		candidate = pathFor(`${baseName}-${suffix}`);
	}
	return candidate;
}

/**
 * Parses the JSON string returned by `check_source` into a Diagnostic array.
 * Returns `null` when `json` is not valid JSON, so callers can surface the
 * parse failure instead of silently treating it as "no diagnostics" (#211).
 */
export function parseDiagnostics(json: string): Diagnostic[] | null {
	try {
		return JSON.parse(json) as Diagnostic[];
	} catch {
		return null;
	}
}

/** Returns only the diagnostics whose severity is `"error"`. */
export function filterErrors(diagnostics: Diagnostic[]): Diagnostic[] {
	return diagnostics.filter((d) => d.severity === "error");
}

/** Returns only the diagnostics whose severity is `"warning"`. */
export function filterWarnings(diagnostics: Diagnostic[]): Diagnostic[] {
	return diagnostics.filter((d) => d.severity === "warning");
}

/** Returns only the diagnostics whose severity is `"info"`. */
export function filterInfos(diagnostics: Diagnostic[]): Diagnostic[] {
	return diagnostics.filter((d) => d.severity === "info");
}

/**
 * A diagnostic split into the pieces the UI renders separately.
 *
 * `line` is kept apart from `text` so main.ts can turn the `Line N` segment
 * into its own clickable element.
 */
export interface DiagnosticParts {
	/** Text before the line label, e.g. `[missing_id] `. Empty for compile errors. */
	prefix: string;
	/** 1-based line within the block; `0` when there is no position. */
	line: number;
	/** The message, plus any trailing badge. */
	text: string;
	/** 1-based column within the block line; absent or `<= 0` means line start. */
	col?: number;
}

export function diagnosticParts(e: Diagnostic): DiagnosticParts {
	return { prefix: "", line: e.line, text: e.message, col: e.col };
}

/**
 * Maps a diagnostic's 1-based column onto a 0-based editor `ch`.
 *
 * `sourceLine` is the block line as the compiler saw it; `editorLine` is the
 * same line in the note, which may carry a quote / list prefix (`> `, `  `)
 * that the block body does not. The prefix is the part of `editorLine` in
 * front of `sourceLine`. When the editor line does not end with the source
 * line the prefix cannot be established, so the cursor stays at the line start.
 *
 * The renderer counts columns in characters (code points), measured against
 * the bundled WASM: `"日本語"` shifts the column by 3, not by 9 bytes. The
 * editor counts UTF-16 units, so astral characters (emoji) are converted.
 */
export function resolveEditorColumn(
	editorLine: string,
	source: string,
	blockLine: number,
	col: number | undefined,
): number {
	if (col === undefined || !Number.isFinite(col) || col <= 0) return 0;
	const sourceLine = source.split(/\r?\n/)[blockLine - 1] ?? "";
	if (!editorLine.endsWith(sourceLine)) return 0;
	const prefix = editorLine.length - sourceLine.length;
	const units = Array.from(sourceLine)
		.slice(0, Math.floor(col) - 1)
		.join("").length;
	return prefix + units;
}

/**
 * Maps a diagnostic's line number onto a line in the note.
 *
 * Diagnostics count from 1 within the code-block body, while
 * `MarkdownSectionInformation.lineStart` is the 0-based line of the opening
 * fence. Body line 1 therefore sits at `lineStart + 1`, which collapses to
 * `lineStart + blockLine`.
 *
 * Returns `null` when the diagnostic carries no position (`line <= 0`), so
 * callers can leave it unclickable instead of jumping to an arbitrary line.
 */
export function resolveEditorLine(
	sectionLineStart: number,
	blockLine: number,
): number | null {
	if (blockLine <= 0) return null;
	return sectionLineStart + blockLine;
}

// ---------------------------------------------------------------------------
// Lint helpers
// ---------------------------------------------------------------------------

export interface LintIssue {
	/** Short rule identifier, e.g. `start_gt_end`, `invalid_tags`. */
	code: string;
	severity: "error" | "warning";
	/** 1-based line number; 0 when no position available. */
	line: number;
	message: string;
	/** Whether `lint_fix_source` can auto-fix this issue. */
	fixable: boolean;
}

/**
 * Parses the JSON string returned by `lint_source` into a LintIssue array.
 * Pure function — can be unit-tested without WASM.
 * Returns `null` when `json` is not valid JSON, so callers can surface the
 * parse failure instead of silently treating it as "no lint issues" (#211).
 */
export function parseLintIssues(json: string): LintIssue[] | null {
	try {
		return JSON.parse(json) as LintIssue[];
	} catch {
		return null;
	}
}

/**
 * Formats lint issues into human-readable strings for display.
 * Includes a `[code]` prefix, line number when > 0, and a ✏ badge when fixable.
 */
export function lintIssueParts(i: LintIssue): DiagnosticParts {
	return {
		prefix: `[${i.code}] `,
		line: i.line,
		text: `${i.message}${i.fixable ? " ✏" : ""}`,
	};
}

/**
 * Fills in the line of position-less "Unknown lane reference" compile errors
 * (`check_source` reports line 0 for them) from the `unknown_lane` lint
 * issues (#554).
 *
 * Both lists follow source order, so they are paired one-to-one only when the
 * counts match; otherwise the correspondence cannot be confirmed and the
 * errors are returned unchanged (no link rather than a wrong one).
 */
export function attachUnknownLaneLines(
	errors: Diagnostic[],
	runLint: () => string,
): Diagnostic[] {
	const isUnknownLane = (e: Diagnostic) =>
		e.line <= 0 && e.message.startsWith("Unknown lane reference");
	const targets = errors.filter(isUnknownLane);
	if (targets.length === 0) return errors;
	let lintIssues: LintIssue[] | null;
	try {
		lintIssues = parseLintIssues(runLint());
	} catch {
		return errors;
	}
	if (lintIssues === null) return errors;
	const lines = lintIssues
		.filter((i) => i.code === "unknown_lane" && i.line > 0)
		.map((i) => i.line);
	const unknownLaneLints = lintIssues.filter((i) => i.code === "unknown_lane");
	if (
		targets.length === 0 ||
		lines.length !== targets.length ||
		unknownLaneLints.length !== targets.length
	) {
		return errors;
	}
	let n = 0;
	return errors.map((e) => (isUnknownLane(e) ? { ...e, line: lines[n++] } : e));
}

/** Coerces the free-text `scale` setting value into `"auto" | "fit" | number`. */
export function parseScaleSetting(raw: string): TdslSettings["scale"] {
	const v = raw.trim().toLowerCase();
	if (v === "fit") return "fit";
	const n = Number(v);
	if (v !== "" && v !== "auto" && Number.isFinite(n) && n > 0) return n;
	return "auto";
}

/** Coerces the free-text `lane_height` setting value into a non-negative integer (0 = renderer default). */
export function parseLaneHeightSetting(raw: string): number {
	const n = Math.floor(Number(raw.trim()));
	return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Reports whether `raw` is a value `parseScaleSetting` interprets literally
 * (empty, `auto`, `fit`, or a positive number) rather than silently falling
 * back to the `"auto"` default. Used by the settings UI to decide whether to
 * show a correction notice and rewrite the input field.
 */
export function isRecognizedScaleInput(raw: string): boolean {
	const v = raw.trim().toLowerCase();
	if (v === "" || v === "auto" || v === "fit") return true;
	const n = Number(v);
	return Number.isFinite(n) && n > 0;
}

/**
 * Resolves a raw `scale` input into the value to store and, when the input was
 * not interpreted literally, the field value and notice the settings UI should
 * show as a correction. The settings tab runs this only after typing stops:
 * validating per keystroke would reject the prefixes of multi-character words
 * (`f` / `fi` on the way to `fit`) and rewrite the field mid-word.
 */
export function commitScaleInput(raw: string): {
	value: TdslSettings["scale"];
	correction: { fieldValue: string; notice: string } | null;
} {
	const value = parseScaleSetting(raw);
	if (isRecognizedScaleInput(raw)) return { value, correction: null };
	return {
		value,
		correction: {
			fieldValue: String(value),
			notice: `Timeline DSL: "${raw}" is not a valid scale value. Reset to "${value}".`,
		},
	};
}

/**
 * Reports whether `raw` is a value `parseLaneHeightSetting` interprets
 * literally (empty, `0`, or a positive integer) rather than silently rounding
 * a decimal down or falling back to the `0` (renderer default) value. Used by the settings UI to decide
 * whether to show a correction notice and rewrite the input field.
 *
 * `0` counts as recognized because the setting is documented as "empty or `0`
 * uses the renderer default" — parseLaneHeightSetting already maps it to that
 * default, so treating it as invalid would reject a value the UI advertises.
 */
export function isRecognizedLaneHeightInput(raw: string): boolean {
	const trimmed = raw.trim();
	if (trimmed === "" || trimmed === "0") return true;
	// 小数は parseLaneHeightSetting が切り捨てるため「そのまま解釈された」入力ではない (#550)。
	const n = Number(trimmed);
	return Number.isInteger(n) && n > 0;
}

/**
 * A debounced function with lifecycle controls: `cancel()` drops a pending
 * call, `flush()` runs it immediately. Both are no-ops when nothing is pending.
 */
export type Debounced<Args extends unknown[]> = ((...args: Args) => void) & {
	cancel: () => void;
	flush: () => void;
};

/**
 * Returns a debounced wrapper around `fn`: repeated calls within `waitMs`
 * of each other collapse into a single call after the last invocation.
 * Used to avoid triggering a full-vault preview rerender on every keystroke
 * in the settings text inputs.
 *
 * The returned function carries `cancel()` / `flush()` so owners can settle a
 * pending call at the end of their lifecycle — without them, a timer armed by
 * the last keystroke can still fire after the plugin is unloaded.
 */
export function debounce<Args extends unknown[]>(
	fn: (...args: Args) => void,
	waitMs: number,
): Debounced<Args> {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pendingArgs: Args | null = null;

	const debounced = (...args: Args) => {
		if (timer !== null) clearTimeout(timer);
		pendingArgs = args;
		timer = setTimeout(() => {
			timer = null;
			const call = pendingArgs as Args;
			pendingArgs = null;
			fn(...call);
		}, waitMs);
	};

	debounced.cancel = () => {
		if (timer !== null) clearTimeout(timer);
		timer = null;
		pendingArgs = null;
	};

	debounced.flush = () => {
		if (timer === null) return;
		clearTimeout(timer);
		timer = null;
		const call = pendingArgs as Args;
		pendingArgs = null;
		fn(...call);
	};

	return debounced;
}

// ---------------------------------------------------------------------------
// Format-command helpers (pure, Obsidian-free, testable)
// ---------------------------------------------------------------------------

/**
 * Strips a fence's nesting prefix (e.g. `"> "` for a callout, `"  "` for an
 * indented list item) from one body line, so the WASM parser only sees DSL
 * text (#251). Blank lines inside the nesting often drop the prefix's
 * trailing whitespace (a callout's blank line is a bare `">"`), so this also
 * tries the prefix with trailing spaces/tabs removed before giving up.
 */
export function stripFencePrefix(line: string, prefix: string): string {
	if (!prefix) return line;
	if (line.startsWith(prefix)) return line.slice(prefix.length);
	const bare = prefix.replace(/[ \t]+$/, "");
	if (bare && line.startsWith(bare)) return line.slice(bare.length);
	// A whitespace-only prefix may be written with tabs on the body lines while
	// the open line used spaces (or vice versa): compare by tab-stop columns.
	if (/^[ \t]+$/.test(prefix)) {
		const target = whitespaceColumns(prefix);
		let cols = 0;
		let i = 0;
		while (i < line.length && cols < target) {
			const ch = line[i];
			if (ch === " ") cols += 1;
			else if (ch === "\t") cols += 4 - (cols % 4);
			else break;
			i++;
		}
		if (cols === target) return line.slice(i);
	}
	// A blockquote prefix may be spaced differently on the body lines than on the
	// open line (`> > ` vs `>> `): match each `>` with an optional following space.
	if (prefix.includes(">")) {
		let pattern = "";
		for (const m of prefix.matchAll(/>[ \t]?|[ \t]+/g)) {
			pattern += m[0].startsWith(">") ? ">[ \\t]?" : "[ \\t]*";
		}
		const match = new RegExp(`^${pattern}`).exec(line);
		if (match) return line.slice(match[0].length);
	}
	return line;
}

/** Columns spanned by a spaces/tabs string; a tab advances to the next multiple of 4. */
function whitespaceColumns(ws: string): number {
	let cols = 0;
	for (const ch of ws) cols += ch === "\t" ? 4 - (cols % 4) : 1;
	return cols;
}

/** Prepends a fence's nesting prefix back onto a transformed body line. */
function restoreFencePrefix(line: string, prefix: string): string {
	return prefix ? prefix + line : line;
}

/**
 * Extracts the body string from a line array given a fence range.
 * Returns the joined text of lines openLine+1 .. closeLine-1 (exclusive).
 *
 * `prefix` is the nesting prefix reported by `findTdslFenceAtCursor` /
 * `listTdslFenceRanges` (empty for a top-level block); it is stripped from
 * each line so a callout's `> ` or a list's indentation never reaches the
 * WASM parser as DSL text (#251).
 */
export function extractFenceBody(
	lines: readonly string[],
	openLine: number,
	closeLine: number,
	prefix = "",
): string {
	const bodyLines: string[] = [];
	for (let i = openLine + 1; i < closeLine; i++) {
		bodyLines.push(stripFencePrefix(lines[i] ?? "", prefix));
	}
	return bodyLines.join("\n");
}

/**
 * Returns the editor `from`/`to` positions for the body of a fence block.
 * `from` is the start of the first body line; `to` is the start of the
 * closing fence line (so `replaceRange` replaces exactly the body and the
 * trailing newline before the closing ``` ).
 */
export function fenceBodyRange(
	openLine: number,
	closeLine: number,
): { from: { line: number; ch: number }; to: { line: number; ch: number } } {
	return {
		from: { line: openLine + 1, ch: 0 },
		to: { line: closeLine, ch: 0 },
	};
}

/**
 * Ensures `text` ends with exactly one newline character.
 * Used to guarantee the closing ``` appears on its own line after the
 * formatted body.
 */
export function ensureTrailingNewline(text: string): string {
	return text.endsWith("\n") ? text : `${text}\n`;
}

/** Editor position, structurally compatible with Obsidian's `EditorPosition`. */
export interface FencePosition {
	line: number;
	ch: number;
}

/**
 * What the format / lint-fix commands should do, decided without touching the
 * editor.
 *
 * `error` carries the exact Notice text; `noop` means the transform returned
 * the body unchanged and the document must not be written (see below);
 * `replace` carries everything `Editor.replaceRange` needs.
 */
export type FenceTransformPlan =
	| { kind: "error"; message: string }
	| { kind: "noop" }
	| { kind: "replace"; text: string; from: FencePosition; to: FencePosition };

/**
 * Decides how to apply `transform` to the body of the tdsl block containing
 * `cursorLine`.
 *
 * Split out of main.ts's `transformCurrentBlock` so the whole decision — which
 * fence, which failure message, write or skip — is testable without an
 * Obsidian `Editor`. The caller is left with the two effects: showing a Notice
 * and calling `replaceRange`.
 *
 * `transform` is a WASM entry point (`format_source` / `lint_fix_source`) that
 * throws a string on parse failure; `errorLabel` names the operation in the
 * resulting message.
 *
 * A transform that returns the body byte-identical yields `noop` rather than a
 * `replace`: replacing text with itself would still push a pointless entry onto
 * the undo stack, and would make the lint-fix command report a fix that never
 * happened.
 *
 * A changed result is run through `transform` once more, and rejected as
 * `error` if that throws.
 */
export function planFenceTransform(
	lines: readonly string[],
	cursorLine: number,
	transform: (body: string) => string,
	errorLabel: string,
): FenceTransformPlan {
	const fence = findTdslFenceAtCursor(lines, cursorLine);
	if (fence.status === "not-in-block") {
		return {
			kind: "error",
			message: "Timeline DSL: Cursor is not inside a tdsl block.",
		};
	}
	if (fence.status === "missing-close") {
		return {
			kind: "error",
			message:
				"Timeline DSL: Could not find the closing fence of the tdsl block.",
		};
	}
	const { openLine, closeLine, prefix } = fence.range;
	const body = extractFenceBody(lines, openLine, closeLine, prefix);

	let result: string;
	try {
		result = transform(body);
	} catch (e) {
		return {
			kind: "error",
			message: `Timeline DSL ${errorLabel} error:\n${String(e)}`,
		};
	}

	// Both sides need the same normalization. `extractFenceBody` joins lines, so
	// the body carries a trailing newline only when its last line is blank;
	// comparing it against the always-newline-terminated `text` made the check
	// pass almost never (#221).
	const text = ensureTrailingNewline(result);
	if (text === ensureTrailingNewline(body)) return { kind: "noop" };

	// The WASM formatter can move a multi-line block comment behind a line
	// comment, which turns the rest of the block comment into code. Never write
	// a result that the same transform cannot parse again (#640).
	try {
		transform(text);
	} catch (e) {
		return {
			kind: "error",
			message: `Timeline DSL ${errorLabel} error: the result would not parse, so the block was left unchanged. Check the comments in the block.\n${String(e)}`,
		};
	}

	// Restore the nesting prefix stripped by `extractFenceBody` onto every
	// transformed body line, but not onto the trailing newline terminator
	// itself — that newline only places the (already-prefixed) closing fence
	// on its own line (#251).
	const restored = prefix
		? ensureTrailingNewline(
				text
					.replace(/\n$/, "")
					.split("\n")
					.map((line) => restoreFencePrefix(line, prefix))
					.join("\n"),
			)
		: text;
	return {
		kind: "replace",
		text: restored,
		...fenceBodyRange(openLine, closeLine),
	};
}
