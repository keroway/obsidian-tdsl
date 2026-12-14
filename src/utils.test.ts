import { afterEach, describe, expect, it, vi } from "vitest";
import {
	collectIgnoredDirectives,
	commitScaleInput,
	DEFAULT_SETTINGS,
	debounce,
	diagnosticParts,
	ensureTrailingNewline,
	estimateItemCount,
	exceedsLargeDiagramThreshold,
	extractFenceBody,
	extractTimelineTitle,
	fenceBodyRange,
	filterErrors,
	filterInfos,
	filterWarnings,
	hasWikidataImport,
	isRecognizedLaneHeightInput,
	isRecognizedScaleInput,
	parseDiagnostics,
	parseLaneHeightSetting,
	parseLintIssues,
	parseRenderDirectives,
	parseScaleSetting,
	planFenceTransform,
	resolveEditorColumn,
	resolveEditorLine,
	resolveRenderOptions,
	resolveUniqueVaultPath,
	SYNTAX_REFERENCE_URL,
	type TdslSettings,
} from "./utils";

// ----------------------------------------------------------------------------
// resolveEditorLine
// ----------------------------------------------------------------------------

describe("resolveEditorLine", () => {
	// lineStart is the 0-based line of the ```tdsl fence, so body line 1 is the
	// line right after it. Getting this off by one sends the cursor to the fence
	// (or into the previous paragraph) instead of the offending statement.
	it("maps body line 1 to the line just after the opening fence", () => {
		expect(resolveEditorLine(10, 1)).toBe(11);
	});

	it("maps later body lines by the same offset", () => {
		expect(resolveEditorLine(10, 5)).toBe(15);
	});

	it("works when the block starts at the top of the note", () => {
		expect(resolveEditorLine(0, 1)).toBe(1);
	});

	it("returns null for a diagnostic with no position", () => {
		expect(resolveEditorLine(10, 0)).toBeNull();
		expect(resolveEditorLine(10, -1)).toBeNull();
	});
});

describe("resolveEditorColumn", () => {
	const src = 'timeline "Demo" { unit year range 0..10; }';

	it("converts a 1-based column to a 0-based ch", () => {
		expect(resolveEditorColumn(src, src, 1, 19)).toBe(18);
	});

	it("adds the quote / list prefix in front of the block line", () => {
		expect(resolveEditorColumn(`> ${src}`, src, 1, 19)).toBe(20);
		expect(resolveEditorColumn(`  ${src}`, src, 1, 1)).toBe(2);
	});

	it("stays at the line start without a usable column", () => {
		expect(resolveEditorColumn(src, src, 1, undefined)).toBe(0);
		expect(resolveEditorColumn(src, src, 1, 0)).toBe(0);
		expect(resolveEditorColumn(src, src, 1, Number.NaN)).toBe(0);
	});

	it("stays at the line start when the prefix cannot be established", () => {
		expect(resolveEditorColumn("something else", src, 1, 5)).toBe(0);
	});

	it("reads the requested block line of a multi-line source", () => {
		expect(resolveEditorColumn("> bb cc", "aa\nbb cc", 2, 4)).toBe(5);
	});

	it("counts BMP multibyte text per character (WASM: col 18 for the JA title)", () => {
		const ja = 'timeline "日本語" { unit year range 0..10; }';
		expect(resolveEditorColumn(ja, ja, 1, 18)).toBe(17);
	});

	it("converts a code point column to UTF-16 units after an astral character", () => {
		const emoji = 'timeline "😀" { x }';
		// col 14 is "{" counted in code points (index 13); the emoji takes 2
		// UTF-16 units, so its editor index is 14.
		expect(emoji.indexOf("{")).toBe(14);
		expect(resolveEditorColumn(emoji, emoji, 1, 14)).toBe(14);
	});

	it("clamps a column past the end of the line", () => {
		expect(resolveEditorColumn(src, src, 1, 999)).toBe(src.length);
	});
});

describe("diagnosticParts", () => {
	it("carries the column through", () => {
		expect(
			diagnosticParts({ severity: "error", message: "m", line: 1, col: 19 }),
		).toEqual({ prefix: "", line: 1, text: "m", col: 19 });
	});
});

// ----------------------------------------------------------------------------
// SYNTAX_REFERENCE_URL
// ----------------------------------------------------------------------------

describe("SYNTAX_REFERENCE_URL", () => {
	// This string is shipped into the error UI, where a typo is only visible by
	// clicking through. Pin the parts that carry meaning.
	it("is an absolute https URL", () => {
		const url = new URL(SYNTAX_REFERENCE_URL);
		expect(url.protocol).toBe("https:");
		expect(url.hostname).toBe("timeline-dsl-lp.pages.dev");
	});

	it("points at the English locale (the plugin UI is English)", () => {
		expect(new URL(SYNTAX_REFERENCE_URL).pathname).toBe("/en/docs/grammar/");
	});
});

// ----------------------------------------------------------------------------
// resolveRenderOptions (directive > setting > built-in)
// ----------------------------------------------------------------------------

describe("resolveRenderOptions", () => {
	it("falls back to built-in defaults with no directives and default settings", () => {
		expect(resolveRenderOptions({})).toEqual({
			scale: 0,
			fit: false,
			grid: "none",
			events: false,
			orientation: "horizontal",
			layout_style: undefined,
			table: false,
			legend: false,
			laneHeight: 0,
		});
	});

	it("applies plugin settings when no directive is present", () => {
		const settings: TdslSettings = {
			theme: "pastel",
			grid: "decade",
			scale: 3,
			events: true,
			orientation: "vertical",
			layoutStyle: "auto",
			table: true,
			legend: true,
			laneHeight: 0,
			panZoom: true,
		};
		expect(resolveRenderOptions({}, settings)).toEqual({
			scale: 3,
			fit: false,
			grid: "decade",
			theme: "pastel",
			events: true,
			orientation: "vertical",
			layout_style: undefined,
			table: true,
			legend: true,
			laneHeight: 0,
		});
	});

	it("lets a block directive override the plugin setting", () => {
		const settings: TdslSettings = {
			theme: "pastel",
			grid: "decade",
			scale: 3,
			events: true,
			orientation: "vertical",
			layoutStyle: "gantt",
			table: true,
			legend: true,
			laneHeight: 0,
			panZoom: true,
		};
		const r = resolveRenderOptions(
			{
				grid: "month",
				theme: "dark",
				scale: 5,
				events: false,
				orientation: "horizontal",
				layout_style: "zigzag",
				table: false,
				legend: false,
			},
			settings,
		);
		expect(r).toMatchObject({
			grid: "month",
			theme: "dark",
			scale: 5,
			events: false,
			orientation: "horizontal",
			layout_style: "zigzag",
			table: false,
			legend: false,
			fit: false,
		});
	});

	it("lane_height: directive wins over setting", () => {
		const r = resolveRenderOptions(
			{ lane_height: 80 },
			{ ...DEFAULT_SETTINGS, laneHeight: 40 },
		);
		expect(r.laneHeight).toBe(80);
	});

	it("lane_height: falls back to settings when no directive", () => {
		const r = resolveRenderOptions({}, { ...DEFAULT_SETTINGS, laneHeight: 40 });
		expect(r.laneHeight).toBe(40);
	});

	it("lane_height: explicit 0 directive overrides a positive setting", () => {
		const r = resolveRenderOptions(
			{ lane_height: 0 },
			{ ...DEFAULT_SETTINGS, laneHeight: 120 },
		);
		expect(r.laneHeight).toBe(0);
	});

	it("lane_height: 0 when both unset", () => {
		expect(resolveRenderOptions({}).laneHeight).toBe(0);
	});

	it("theme: auto leaves the renderer theme unset", () => {
		const r = resolveRenderOptions({}, { ...DEFAULT_SETTINGS, theme: "auto" });
		expect(r.theme).toBeUndefined();
	});

	it.each([5, "fit"] as const)(
		"`scale: auto` directive overrides the setting %s",
		(scale) => {
			const r = resolveRenderOptions(parseRenderDirectives("//! scale: auto"), {
				...DEFAULT_SETTINGS,
				scale,
			});
			expect(r.scale).toBe(0);
			expect(r.fit).toBe(false);
		},
	);

	it("`theme: auto` / `layout_style: auto` directives override fixed settings", () => {
		const r = resolveRenderOptions(
			parseRenderDirectives("//! theme: AUTO\n//! layout_style: Auto"),
			{ ...DEFAULT_SETTINGS, theme: "dark", layoutStyle: "gantt" },
		);
		expect(r.theme).toBeUndefined();
		expect(r.layout_style).toBeUndefined();
	});

	it("the last of `auto` and a fixed value wins", () => {
		const fixed = resolveRenderOptions(
			parseRenderDirectives(
				"//! scale: auto\n//! scale: fit\n//! theme: auto\n//! theme: print",
			),
		);
		expect(fixed).toMatchObject({ fit: true, scale: 0, theme: "print" });
		const auto = resolveRenderOptions(
			parseRenderDirectives("//! scale: fit\n//! scale: auto"),
		);
		expect(auto).toMatchObject({ fit: false, scale: 0 });
	});

	it("does not warn about `auto` values", () => {
		expect(
			collectIgnoredDirectives(
				"//! scale: auto\n//! theme: auto\n//! layout_style: auto",
			),
		).toEqual([]);
	});

	it("settings scale: fit produces fit=true / scale=0", () => {
		const r = resolveRenderOptions({}, { ...DEFAULT_SETTINGS, scale: "fit" });
		expect(r.fit).toBe(true);
		expect(r.scale).toBe(0);
	});

	it("orientation: falls back to settings when no directive", () => {
		const r = resolveRenderOptions(
			{},
			{ ...DEFAULT_SETTINGS, orientation: "vertical" },
		);
		expect(r.orientation).toBe("vertical");
	});

	it("orientation: directive wins over setting", () => {
		const r = resolveRenderOptions(
			{ orientation: "horizontal" },
			{ ...DEFAULT_SETTINGS, orientation: "vertical" },
		);
		expect(r.orientation).toBe("horizontal");
	});

	it("table / legend: fall back to settings when no directive", () => {
		const r = resolveRenderOptions(
			{},
			{ ...DEFAULT_SETTINGS, table: true, legend: true },
		);
		expect(r.table).toBe(true);
		expect(r.legend).toBe(true);
	});

	// `false` is a meaningful directive value here, not "unset" — a block must be
	// able to switch the table/legend back off when the vault default turns them on.
	it("table / legend: a directive of false overrides a setting of true", () => {
		const r = resolveRenderOptions(
			{ table: false, legend: false },
			{ ...DEFAULT_SETTINGS, table: true, legend: true },
		);
		expect(r.table).toBe(false);
		expect(r.legend).toBe(false);
	});

	it("table / legend: directive of true overrides a setting of false", () => {
		const r = resolveRenderOptions(
			{ table: true, legend: true },
			{ ...DEFAULT_SETTINGS, table: false, legend: false },
		);
		expect(r.table).toBe(true);
		expect(r.legend).toBe(true);
	});

	it("directive fit overrides a numeric settings scale", () => {
		const r = resolveRenderOptions(
			{ fit: true },
			{ ...DEFAULT_SETTINGS, scale: 8 },
		);
		expect(r.fit).toBe(true);
		expect(r.scale).toBe(0);
	});
});

// ----------------------------------------------------------------------------
// parseRenderDirectives
// ----------------------------------------------------------------------------

describe("collectIgnoredDirectives missing colon (#544)", () => {
	it("flags a known key without a colon", () => {
		const d = collectIgnoredDirectives(
			"//! theme = dark\n//! theme dark\n//! theme: dark\n//! note hello\n//! themes",
		);
		expect(d.map((x) => x.line)).toEqual([1, 2]);
		expect(d[0].message).toContain("missing `:`");
		expect(d[0].message).toContain("//! theme: <value>");
	});

	it("keeps warning for a bad value with a colon", () => {
		const d = collectIgnoredDirectives("//! theme: darkk");
		expect(d).toHaveLength(1);
		expect(d[0].message).toContain("`darkk`");
	});
});

describe("collectIgnoredDirectives column in code points (#569)", () => {
	it("counts an astral char in a preceding block comment as one column", () => {
		const d = collectIgnoredDirectives("/* 😀 */ //! theme: wrong");
		expect(d).toHaveLength(1);
		expect(d[0].col).toBe(9);
	});

	it("does the same for the missing-colon warning", () => {
		const d = collectIgnoredDirectives("/* 😀😀 */ //! theme wrong");
		expect(d).toHaveLength(1);
		expect(d[0].col).toBe(10);
	});

	it("keeps the ASCII column", () => {
		const d = collectIgnoredDirectives("/* A */ //! theme: wrong");
		expect(d[0].col).toBe(9);
	});
});

describe("directives after U+2028 / U+2029 inside a line comment (#576)", () => {
	it.each([0x2028, 0x2029])("neither applies nor warns: U+%s", (code) => {
		const sep = String.fromCharCode(code);
		expect(parseRenderDirectives(`// note ${sep}//! scale: 30`)).toEqual({});
		expect(collectIgnoredDirectives(`// note ${sep}//! theme: darkk`)).toEqual(
			[],
		);
		expect(collectIgnoredDirectives(`// note ${sep}//! theme dark`)).toEqual(
			[],
		);
	});

	it("still applies a directive on the line after LF", () => {
		expect(parseRenderDirectives("// note \n//! scale: 30").scale).toBe(30);
	});
});

describe("directives after a lone CR inside a line comment (#603)", () => {
	it("neither applies nor warns", () => {
		expect(parseRenderDirectives("// note \r//! scale: 30")).toEqual({});
		expect(collectIgnoredDirectives("// note \r//! theme: darkk")).toEqual([]);
		expect(collectIgnoredDirectives("// note \r//! theme dark")).toEqual([]);
	});

	it("still applies directives on lines ending with CRLF", () => {
		const source = "// note\r\n//! scale: 30\r\n//! grid: year\r\n";
		expect(parseRenderDirectives(source)).toMatchObject({
			scale: 30,
			grid: "year",
		});
		expect(collectIgnoredDirectives(source)).toEqual([]);
	});
});

describe("collectIgnoredDirectives unknown key shapes (#555)", () => {
	it.each([
		"//! 1theme: dark",
		"//! _theme: dark",
		"//! theme.dark: dark",
		"//! theme1: dark",
	])("warns once about an unknown key: %s", (line) => {
		const d = collectIgnoredDirectives(`${line}\ntimeline {}`);
		expect(d).toHaveLength(1);
		expect(d[0].line).toBe(1);
		expect(d[0].message).toContain("Unknown directive");
	});

	it("does not report a missing colon when a colon exists", () => {
		const d = collectIgnoredDirectives("//! theme.dark: dark");
		expect(d.some((x) => x.message.includes("missing `:`"))).toBe(false);
	});

	it("does not report a missing colon when a space precedes the colon", () => {
		const d = collectIgnoredDirectives("//! theme.dark : dark");
		expect(d).toHaveLength(1);
		expect(d[0].message).toContain("Unknown directive");
	});

	it("stays silent for the valid form", () => {
		expect(collectIgnoredDirectives("//! theme: dark")).toEqual([]);
	});
});

describe("collectIgnoredDirectives (#517)", () => {
	it("returns nothing for valid directives", () => {
		expect(
			collectIgnoredDirectives(
				"//! scale: fit\n//! grid: decade\n//! theme: dark\n//! events: on\n//! lane_height: 40",
			),
		).toEqual([]);
	});

	it("flags unknown keys and invalid values with 1-based lines", () => {
		const d = collectIgnoredDirectives(
			"//! scle: 3\ntimeline {}\n//! theme: darkk\n//! grid: decade\n//! scale: -1",
		);
		expect(d.map((x) => x.line)).toEqual([1, 3, 5]);
		expect(d[0].message).toContain("Unknown directive `scle`");
		expect(d[1].message).toContain("`darkk`");
		expect(d.every((x) => x.severity === "warning")).toBe(true);
	});

	it("flags hyphenated keys and empty values", () => {
		const d = collectIgnoredDirectives("//! layout-style: gantt\n//! theme:");
		expect(d.map((x) => x.line)).toEqual([1, 2]);
		expect(d[0].message).toContain("Unknown directive `layout-style`");
		expect(d[1].message).toContain("no value");
	});

	it("flags unknown keys that contain digits (#534)", () => {
		const d = collectIgnoredDirectives("//! grid2: year\n//! grid_typo: year");
		expect(d.map((x) => x.line)).toEqual([1, 2]);
		expect(d[0].message).toContain("Unknown directive `grid2`");
		expect(d[1].message).toContain("Unknown directive `grid_typo`");
	});

	it("flags fractional lane_height and ignores directives in block comments", () => {
		const d = collectIgnoredDirectives(
			"/*\n//! theme: darkk\n*/\n//! lane_height: 0.5",
		);
		expect(d).toHaveLength(1);
		expect(d[0].line).toBe(4);
	});
});

describe("parseRenderDirectives", () => {
	it("returns an empty object when there are no directives", () => {
		expect(parseRenderDirectives(`timeline "T" { unit year; }`)).toEqual({});
	});

	it("parses all supported directives", () => {
		const src = `//! scale: 3\n//! grid: decade\n//! theme: dark\n//! orientation: vertical\n//! layout_style: gantt\n//! events: on\n//! table: off\n//! legend: on\n//! lane_height: 60\ntimeline "T" {}`;
		expect(parseRenderDirectives(src)).toEqual({
			scale: 3,
			fit: false,
			grid: "decade",
			theme: "dark",
			orientation: "vertical",
			layout_style: "gantt",
			events: true,
			table: false,
			legend: true,
			lane_height: 60,
		});
	});

	it("lane_height: parses a positive integer", () => {
		expect(parseRenderDirectives(`//! lane_height: 40`).lane_height).toBe(40);
	});

	it("lane_height: truncates to integer", () => {
		expect(parseRenderDirectives(`//! lane_height: 45.7`).lane_height).toBe(45);
	});

	it("lane_height: keeps an explicit 0 and ignores negative values", () => {
		expect(parseRenderDirectives(`//! lane_height: 0`).lane_height).toBe(0);
		expect(
			parseRenderDirectives(`//! lane_height: -10`).lane_height,
		).toBeUndefined();
	});

	it("lane_height: 空白だけの値は未指定扱いで、明示的な 0 と区別される (#533)", () => {
		expect(
			parseRenderDirectives(`//! lane_height:   `).lane_height,
		).toBeUndefined();
		expect(
			parseRenderDirectives(`//! lane_height:`).lane_height,
		).toBeUndefined();
		expect(parseRenderDirectives(`//! lane_height: 0`).lane_height).toBe(0);
	});

	it("parses `scale: fit` as fit=true with no numeric scale", () => {
		const d = parseRenderDirectives(`//! scale: fit\ntimeline "T" {}`);
		expect(d.fit).toBe(true);
		expect(d.scale).toBeUndefined();
	});

	it("treats `scale: fit` case-insensitively", () => {
		expect(parseRenderDirectives(`//! scale: FIT`).fit).toBe(true);
	});

	it("a numeric scale sets fit=false (mutually exclusive)", () => {
		const d = parseRenderDirectives(`//! scale: 4`);
		expect(d.scale).toBe(4);
		expect(d.fit).toBe(false);
	});

	it("ignores unknown keys and out-of-range values", () => {
		const src = `//! scale: -2\n//! grid: galaxy\n//! layout_style: 3d\n//! foo: bar`;
		expect(parseRenderDirectives(src)).toEqual({});
	});

	it("parses layout_style", () => {
		expect(parseRenderDirectives(`//! layout_style: gantt`).layout_style).toBe(
			"gantt",
		);
		expect(
			parseRenderDirectives(`//! layout_style: group-bands`).layout_style,
		).toBe("group-bands");
		expect(parseRenderDirectives(`//! LAYOUT_STYLE: ZIGZAG`).layout_style).toBe(
			"zigzag",
		);
	});

	it("parses on/true/yes/1 and off/false/no/0 for booleans (#336)", () => {
		for (const key of ["events", "table", "legend"] as const) {
			for (const v of ["on", "true", "YES", "1"]) {
				expect(parseRenderDirectives(`//! ${key}: ${v}`)[key]).toBe(true);
			}
			for (const v of ["off", "false", "No", "0"]) {
				expect(parseRenderDirectives(`//! ${key}: ${v}`)[key]).toBe(false);
			}
		}
	});

	it("ignores invalid boolean values so defaults survive (#336)", () => {
		const src = `//! events: typo\n//! table: nope\n//! legend: maybe`;
		const d = parseRenderDirectives(src);
		expect(d).toEqual({});
		const r = resolveRenderOptions(d, {
			...DEFAULT_SETTINGS,
			events: true,
			table: true,
			legend: true,
		});
		expect(r.events).toBe(true);
		expect(r.table).toBe(true);
		expect(r.legend).toBe(true);
	});

	it("keeps an earlier valid boolean when a later one is invalid (#336)", () => {
		const src = `//! events: off\n//! events: typo`;
		expect(parseRenderDirectives(src).events).toBe(false);
	});

	it("is case-insensitive for keys and enum values", () => {
		expect(parseRenderDirectives(`//! GRID: Decade`).grid).toBe("decade");
	});

	it("ignores a directive commented out inside a block comment (#263)", () => {
		const src = [
			"/*",
			" //! orientation: vertical",
			'timeline "Commented title" {',
			"import wikidata {",
			"*/",
			'timeline "Real title" { unit year; range 0..10; }',
		].join("\n");
		expect(parseRenderDirectives(src)).toEqual({});
	});

	it("ignores a directive line inside a multi-line string (#310)", () => {
		const src = [
			'timeline "Title',
			"//! theme: dark",
			'//! table: on",',
			'end" { unit year; range 1..2; }',
		].join("\n");
		expect(parseRenderDirectives(src)).toEqual({});
	});

	it("still applies a directive after a multi-line string closes (#310)", () => {
		const src = [
			'timeline "A',
			"//! theme: dark",
			'B" {',
			"//! grid: decade",
			"unit year; range 1..2; }",
		].join("\n");
		expect(parseRenderDirectives(src)).toEqual({ grid: "decade" });
	});

	it("does not let an empty value swallow the next directive (#326)", () => {
		expect(parseRenderDirectives("//! grid:\n//! theme: dark")).toEqual({
			theme: "dark",
		});
		expect(parseRenderDirectives("//! events:\n//! table: on")).toEqual({
			table: true,
		});
	});
});

// ----------------------------------------------------------------------------
// hasWikidataImport
// ----------------------------------------------------------------------------

describe("hasWikidataImport", () => {
	it("returns true for a bare import wikidata line", () => {
		expect(hasWikidataImport("import wikidata")).toBe(true);
	});

	it("returns true when import wikidata appears among other lines", () => {
		const source = `timeline "My Timeline"\nimport wikidata\nspan 2020 2025 "Era"`;
		expect(hasWikidataImport(source)).toBe(true);
	});

	it("returns true with leading whitespace before import", () => {
		expect(hasWikidataImport("  import wikidata")).toBe(true);
	});

	it("returns false for a source with no import wikidata", () => {
		const source = `timeline "My Timeline"\nspan 2020 2025 "Era"`;
		expect(hasWikidataImport(source)).toBe(false);
	});

	it('returns false when "wikidata" appears inside a string (no import keyword)', () => {
		expect(hasWikidataImport('span 2020 2025 "wikidata item"')).toBe(false);
	});

	it('returns false for a partial keyword match like "import wikidataX"', () => {
		expect(hasWikidataImport("import wikidataX")).toBe(false);
	});

	it("returns false for an empty string", () => {
		expect(hasWikidataImport("")).toBe(false);
	});

	it("returns false for an import wikidata line inside a block comment (#263)", () => {
		const source = '/*\nimport wikidata {\n*/\ntimeline "Real" {}';
		expect(hasWikidataImport(source)).toBe(false);
	});

	it("returns false for an import wikidata line inside a multi-line string (#330)", () => {
		const source = 'timeline "example\nimport wikidata\n" {}';
		expect(hasWikidataImport(source)).toBe(false);
	});

	it("returns true for a real import that follows a multi-line string (#330)", () => {
		const source = 'timeline "a\nb" {}\nimport wikidata {}';
		expect(hasWikidataImport(source)).toBe(true);
	});

	it("returns true for an import on the same line as the timeline declaration (#535)", () => {
		const same = 'timeline "T" { unit year; range 1..10; } import wikidata {}';
		const split =
			'timeline "T" { unit year; range 1..10; }\nimport wikidata {}';
		expect(hasWikidataImport(same)).toBe(true);
		expect(hasWikidataImport(split)).toBe(true);
	});

	it("returns false for a line-comment or identifier-suffixed import (#535)", () => {
		expect(hasWikidataImport("// import wikidata")).toBe(false);
		expect(hasWikidataImport("x {} // import wikidata {}")).toBe(false);
		expect(hasWikidataImport("my_import wikidata")).toBe(false);
	});
});

// ----------------------------------------------------------------------------
// estimateItemCount / exceedsLargeDiagramThreshold
// ----------------------------------------------------------------------------

describe("estimateItemCount", () => {
	it("counts span, event, and event_range declarations", () => {
		const source = [
			'span a 2020 2025 "Era" {};',
			'event b 2021 "Point" {};',
			'event_range c 2022 2023 "Range" {};',
		].join("\n");
		expect(estimateItemCount(source)).toBe(3);
	});

	it("does not double-count event_range as both event_range and event", () => {
		expect(estimateItemCount('event_range c 2022 2023 "Range" {};')).toBe(1);
	});

	it("returns 0 for a source with no items", () => {
		expect(
			estimateItemCount('timeline "Empty"\nunit year;\nrange 0..10;'),
		).toBe(0);
	});

	it("returns 0 for an empty string", () => {
		expect(estimateItemCount("")).toBe(0);
	});

	it("does not count keywords inside line comments, block comments or strings (#540)", () => {
		const source = [
			'timeline "event event" { unit year; range 0..100; }',
			'lane "Main" as main {}',
			'span main 10..50 "An era" {};',
			`// ${"event ".repeat(500)}`,
			"/* span event */",
		].join("\n");
		expect(estimateItemCount(source)).toBe(1);
		expect(exceedsLargeDiagramThreshold(source)).toBe(false);
	});

	it("still counts real declarations after a comment line (#540)", () => {
		const items = Array.from(
			{ length: 501 },
			(_, i) => `event main ${i} "e" {};`,
		);
		const source = ["// note", ...items].join("\n");
		expect(estimateItemCount(source)).toBe(501);
		expect(exceedsLargeDiagramThreshold(source)).toBe(true);
	});

	it("does not split hyphenated identifiers such as main-span (#543)", () => {
		const build = (lane: string) =>
			[
				'timeline "Demo" { unit year; range 0..1000; }',
				`lane "Main" as ${lane} {}`,
				...Array.from(
					{ length: 251 },
					(_, i) => `span ${lane} ${i}..${i + 1} "Item ${i}" {};`,
				),
			].join("\n");
		expect(estimateItemCount(build("main"))).toBe(251);
		expect(estimateItemCount(build("main-span"))).toBe(251);
		expect(exceedsLargeDiagramThreshold(build("main-span"))).toBe(false);
	});

	it("does not count a lane whose whole ID is span or event (#559)", () => {
		const build = (lane: string, kw: string) =>
			[
				'timeline "Demo" { unit year; range 0..600; }',
				`lane "Main" as ${lane} {}`,
				...Array.from(
					{ length: 250 },
					(_, i) => `${kw} ${lane} ${i + 1} "Item ${i + 1}" {};`,
				),
			].join("\n");
		expect(estimateItemCount(build("main", "event"))).toBe(250);
		expect(estimateItemCount(build("span", "event"))).toBe(250);
		expect(estimateItemCount(build("event", "event"))).toBe(250);
		expect(exceedsLargeDiagramThreshold(build("span", "event"))).toBe(false);
	});

	it("does not count a property value such as origin span (#561)", () => {
		const build = (origin: string, n: number) =>
			[
				'timeline "Audit" { unit year; range 0..600; }',
				'lane "Main" as main {}',
				...Array.from(
					{ length: n },
					(_, i) => `event main ${i + 1} "Item" { origin ${origin}; };`,
				),
			].join("\n");
		expect(estimateItemCount(build("span", 251))).toBe(251);
		expect(estimateItemCount(build("manual", 251))).toBe(251);
		expect(exceedsLargeDiagramThreshold(build("span", 251))).toBe(false);
		expect(exceedsLargeDiagramThreshold(build("span", 501))).toBe(true);
	});

	it("still flags 501 real declarations with a span lane (#559)", () => {
		const items = Array.from(
			{ length: 501 },
			(_, i) => `event span ${i} "e" {};`,
		);
		expect(estimateItemCount(items.join("\n"))).toBe(501);
		expect(exceedsLargeDiagramThreshold(items.join("\n"))).toBe(true);
	});

	it("still flags 501 real declarations with a hyphenated lane (#543)", () => {
		const items = Array.from(
			{ length: 501 },
			(_, i) => `span main-span ${i}..${i + 1} "e" {};`,
		);
		expect(exceedsLargeDiagramThreshold(items.join("\n"))).toBe(true);
	});
});

describe("exceedsLargeDiagramThreshold", () => {
	it("returns false for a small diagram", () => {
		expect(exceedsLargeDiagramThreshold('span a 1..2 "x" {};')).toBe(false);
	});

	it("returns true once the item count exceeds the threshold", () => {
		const source = Array.from(
			{ length: 501 },
			(_, i) => `span s${i} ${i}..${i + 1} "x" {};`,
		).join("\n");
		expect(exceedsLargeDiagramThreshold(source)).toBe(true);
	});

	it("returns false right at the threshold", () => {
		const source = Array.from(
			{ length: 500 },
			(_, i) => `span s${i} ${i}..${i + 1} "x" {};`,
		).join("\n");
		expect(exceedsLargeDiagramThreshold(source)).toBe(false);
	});
});

// ----------------------------------------------------------------------------
// resolveUniqueVaultPath
// ----------------------------------------------------------------------------

describe("resolveUniqueVaultPath", () => {
	it("uses the base name unchanged when there is no conflict", () => {
		const path = resolveUniqueVaultPath(
			"Notes",
			"My Note-timeline",
			"svg",
			() => false,
		);
		expect(path).toBe("Notes/My Note-timeline.svg");
	});

	it("joins without a leading slash when the folder is the vault root", () => {
		const path = resolveUniqueVaultPath(
			"",
			"Note-timeline",
			"svg",
			() => false,
		);
		expect(path).toBe("Note-timeline.svg");
	});

	it("appends -2 when the base name is taken", () => {
		const taken = new Set(["Notes/Note-timeline.svg"]);
		const path = resolveUniqueVaultPath("Notes", "Note-timeline", "svg", (p) =>
			taken.has(p),
		);
		expect(path).toBe("Notes/Note-timeline-2.svg");
	});

	it("keeps incrementing past multiple conflicts", () => {
		const taken = new Set([
			"Notes/Note-timeline.svg",
			"Notes/Note-timeline-2.svg",
			"Notes/Note-timeline-3.svg",
		]);
		const path = resolveUniqueVaultPath("Notes", "Note-timeline", "svg", (p) =>
			taken.has(p),
		);
		expect(path).toBe("Notes/Note-timeline-4.svg");
	});

	it("never reports a path that exists() flags as taken", () => {
		const exists = vi.fn().mockReturnValue(true);
		let calls = 0;
		const guarded = (p: string) => {
			calls++;
			if (calls > 5) return false; // avoid an infinite loop if the guard breaks
			return exists(p);
		};
		const path = resolveUniqueVaultPath("", "x", "svg", guarded);
		expect(path).toBe("x-6.svg");
	});
});

// ----------------------------------------------------------------------------
// extractTimelineTitle
// ----------------------------------------------------------------------------

describe("extractTimelineTitle", () => {
	it('extracts the title from a timeline "..." line', () => {
		expect(extractTimelineTitle('timeline "My Project"')).toBe("My Project");
	});

	it("extracts title when it appears after other lines", () => {
		const source = `# comment\ntimeline "Hello World"\nspan 2020 2025 "Era"`;
		expect(extractTimelineTitle(source)).toBe("Hello World");
	});

	it("extracts title with leading whitespace before timeline keyword", () => {
		expect(extractTimelineTitle('  timeline "Indented"')).toBe("Indented");
	});

	it('returns null when no timeline "..." line exists', () => {
		expect(extractTimelineTitle('span 2020 2025 "Era"')).toBeNull();
	});

	it("returns null when the title is empty string", () => {
		expect(extractTimelineTitle('timeline ""')).toBeNull();
	});

	it("returns null when the title is whitespace only", () => {
		expect(extractTimelineTitle('timeline "   "')).toBeNull();
	});

	it("trims surrounding whitespace from the title", () => {
		expect(extractTimelineTitle('timeline "  Padded  "')).toBe("Padded");
	});

	it("keeps text after an escaped double quote (#370)", () => {
		expect(
			extractTimelineTitle('timeline "He said \\"Hello\\"" { unit year; }'),
		).toBe('He said "Hello"');
	});

	it("unescapes an escaped backslash and ends at the real closing quote", () => {
		expect(extractTimelineTitle('timeline "a\\\\" { unit year; }')).toBe("a\\");
	});

	it("extracts a multi-line title and folds line breaks into one space (#376)", () => {
		expect(
			extractTimelineTitle('timeline "First\nSecond" { unit year; }'),
		).toBe("First Second");
		expect(
			extractTimelineTitle('timeline "First\r\n  Second" { unit year; }'),
		).toBe("First Second");
	});

	it("skips a title commented out inside a block comment (#263)", () => {
		const source = [
			"/*",
			'timeline "Commented title" {',
			"*/",
			'timeline "Real title" { unit year; range 0..10; }',
		].join("\n");
		expect(extractTimelineTitle(source)).toBe("Real title");
	});

	it("extracts the title after an import declaration on the same line (#423)", () => {
		expect(
			extractTimelineTitle(
				'import wikidata {} timeline "Actual title" { unit year; range 1..10; }',
			),
		).toBe("Actual title");
	});

	it("ignores timeline declarations inside strings and line comments (#423)", () => {
		const source = [
			'// timeline "Line comment"',
			'import wikidata { q "x timeline \\"Fake\\" y" } timeline "Real" { }',
		].join("\n");
		expect(extractTimelineTitle(source)).toBe("Real");
	});

	it("does not treat an identifier ending in timeline as the keyword (#423)", () => {
		expect(extractTimelineTitle('mytimeline "No"')).toBeNull();
	});

	describe("no whitespace before the opening quote (#508)", () => {
		it("reads a declaration name without a space", () => {
			expect(
				extractTimelineTitle('timeline"Visible" { unit year; range 0..100; }'),
			).toBe("Visible");
		});

		it("reads a title property without a space", () => {
			expect(
				extractTimelineTitle(
					'timeline "Declared" { title"Visible"; unit year; range 0..100; }',
				),
			).toBe("Visible");
		});

		it("matches the spaced form", () => {
			const a = 'timeline"X" { title"Y"; }';
			const b = 'timeline "X" { title "Y"; }';
			expect(extractTimelineTitle(a)).toBe(extractTimelineTitle(b));
		});

		it("still rejects identifiers ending in the keyword", () => {
			expect(extractTimelineTitle('mytimeline"No"')).toBeNull();
			expect(extractTimelineTitle('timeline "D" { mytitle"No"; }')).toBe("D");
		});
	});

	describe("line comments between tokens (#487)", () => {
		it("reads a declaration name after a line comment", () => {
			const source = 'timeline // comment\n"Demo" { unit year; }';
			expect(extractTimelineTitle(source)).toBe("Demo");
		});

		it("reads a title property after a line comment", () => {
			const source =
				'timeline "Demo" { title // comment\n"Visible"; unit year; }';
			expect(extractTimelineTitle(source)).toBe("Visible");
		});

		it("keeps // inside strings", () => {
			const source = 'timeline "http://example.com" { unit year; }';
			expect(extractTimelineTitle(source)).toBe("http://example.com");
		});
	});

	describe("title property (#427)", () => {
		it("prefers the title property over the declaration name", () => {
			const source =
				'timeline "Internal" { title "Visible"; unit year; range 2000..2030; }';
			expect(extractTimelineTitle(source)).toBe("Visible");
		});

		it("falls back to the declaration name when there is no title property", () => {
			expect(extractTimelineTitle('timeline "Internal" { unit year; }')).toBe(
				"Internal",
			);
		});

		it("ignores title text inside comments and strings", () => {
			const source = [
				'timeline "Internal" {',
				'  // title "LineComment";',
				'  /* title "BlockComment"; */',
				"  unit year;",
				'  span a 2000..2001 "title \\"InString\\"" {};',
				"}",
			].join("\n");
			expect(extractTimelineTitle(source)).toBe("Internal");
		});

		it("ignores a title that is nested deeper than the timeline body", () => {
			const source =
				'timeline "Internal" { unit year; lane "A" as a {} span a 1..2 "X" { title "Nested"; }; }';
			expect(extractTimelineTitle(source)).toBe("Internal");
		});

		it("unescapes and collapses whitespace in the title property", () => {
			const source = 'timeline "Internal" { title "A  \\"B\\"\nC"; }';
			expect(extractTimelineTitle(source)).toBe('A "B" C');
		});

		it("uses the last title property when several are given (#431)", () => {
			const source =
				'timeline "Internal" { title "First"; title "Last"; unit year; }';
			expect(extractTimelineTitle(source)).toBe("Last");
		});

		it("does not reuse the previous title when the last one is blank (#470)", () => {
			expect(
				extractTimelineTitle(
					'timeline "Internal" { title "First"; title "  "; }',
				),
			).toBeNull();
			expect(
				extractTimelineTitle(
					'timeline "Declared" { title "First"; title ""; }',
				),
			).toBeNull();
		});

		it("returns null when the only title property is blank (#470)", () => {
			expect(
				extractTimelineTitle('timeline "Internal" { title "  "; }'),
			).toBeNull();
		});

		it("uses a later non-blank title after a blank one", () => {
			expect(
				extractTimelineTitle('timeline "Internal" { title ""; title "Last"; }'),
			).toBe("Last");
		});
	});
});

// ----------------------------------------------------------------------------
// parseDiagnostics
// ----------------------------------------------------------------------------

describe("parseDiagnostics", () => {
	it("parses an empty array", () => {
		expect(parseDiagnostics("[]")).toEqual([]);
	});

	it("parses a single diagnostic entry", () => {
		const json = JSON.stringify([
			{ severity: "error", message: "bad token", line: 3, col: 5 },
		]);
		expect(parseDiagnostics(json)).toEqual([
			{ severity: "error", message: "bad token", line: 3, col: 5 },
		]);
	});

	it("parses multiple diagnostics with mixed severities", () => {
		const json = JSON.stringify([
			{ severity: "error", message: "err1", line: 1, col: 1 },
			{ severity: "warning", message: "warn1", line: 2, col: 3 },
		]);
		const result = parseDiagnostics(json);
		expect(result).toHaveLength(2);
		expect(result?.[0].severity).toBe("error");
		expect(result?.[1].severity).toBe("warning");
	});

	it("returns null for invalid JSON instead of silently dropping diagnostics", () => {
		expect(parseDiagnostics("not json")).toBeNull();
	});
});

// ----------------------------------------------------------------------------
// filterErrors
// ----------------------------------------------------------------------------

describe("filterErrors", () => {
	it('returns only diagnostics with severity "error"', () => {
		const diagnostics = [
			{ severity: "error", message: "e1", line: 1, col: 1 },
			{ severity: "warning", message: "w1", line: 2, col: 2 },
			{ severity: "error", message: "e2", line: 3, col: 3 },
			{ severity: "info", message: "i1", line: 4, col: 4 },
		];
		const errors = filterErrors(diagnostics);
		expect(errors).toHaveLength(2);
		expect(errors.every((d) => d.severity === "error")).toBe(true);
	});

	it("returns an empty array when there are no errors", () => {
		const diagnostics = [
			{ severity: "warning", message: "w1", line: 1, col: 1 },
		];
		expect(filterErrors(diagnostics)).toEqual([]);
	});

	it("returns an empty array for an empty input", () => {
		expect(filterErrors([])).toEqual([]);
	});
});

// ----------------------------------------------------------------------------
// filterWarnings / filterInfos
// ----------------------------------------------------------------------------

describe("filterWarnings", () => {
	it('returns only diagnostics with severity "warning"', () => {
		const diagnostics = [
			{ severity: "error", message: "e1", line: 1, col: 1 },
			{ severity: "warning", message: "w1", line: 2, col: 2 },
			{ severity: "info", message: "i1", line: 3, col: 3 },
			{ severity: "warning", message: "w2", line: 4, col: 4 },
		];
		const result = filterWarnings(diagnostics);
		expect(result).toHaveLength(2);
		expect(result.every((d) => d.severity === "warning")).toBe(true);
	});

	it("returns an empty array for empty input", () => {
		expect(filterWarnings([])).toEqual([]);
	});
});

describe("filterInfos", () => {
	it('returns only diagnostics with severity "info"', () => {
		const diagnostics = [
			{ severity: "error", message: "e1", line: 1, col: 1 },
			{ severity: "info", message: "i1", line: 2, col: 2 },
		];
		const result = filterInfos(diagnostics);
		expect(result).toHaveLength(1);
		expect(result[0].severity).toBe("info");
	});

	it("returns an empty array for empty input", () => {
		expect(filterInfos([])).toEqual([]);
	});
});

// ----------------------------------------------------------------------------
// parseLintIssues
// ----------------------------------------------------------------------------

describe("parseLintIssues", () => {
	it("parses an empty array", () => {
		expect(parseLintIssues("[]")).toEqual([]);
	});

	it("parses a single lint issue", () => {
		const json = JSON.stringify([
			{
				code: "start_gt_end",
				severity: "warning",
				line: 5,
				message: "start is after end",
				fixable: true,
			},
		]);
		expect(parseLintIssues(json)).toEqual([
			{
				code: "start_gt_end",
				severity: "warning",
				line: 5,
				message: "start is after end",
				fixable: true,
			},
		]);
	});

	it("returns null for invalid JSON instead of silently dropping lint issues", () => {
		expect(parseLintIssues("not json")).toBeNull();
	});
});

// ----------------------------------------------------------------------------
// parseScaleSetting
// ----------------------------------------------------------------------------

describe("parseScaleSetting", () => {
	it('returns "auto" for empty string', () => {
		expect(parseScaleSetting("")).toBe("auto");
	});

	it('returns "auto" for the literal "auto"', () => {
		expect(parseScaleSetting("auto")).toBe("auto");
	});

	it('returns "auto" for whitespace-only input', () => {
		expect(parseScaleSetting("  ")).toBe("auto");
	});

	it('returns "fit" for "fit"', () => {
		expect(parseScaleSetting("fit")).toBe("fit");
	});

	it('returns "fit" regardless of case', () => {
		expect(parseScaleSetting("FIT")).toBe("fit");
	});

	it("returns the numeric value for a positive number string", () => {
		expect(parseScaleSetting("5")).toBe(5);
	});

	it("returns the numeric value for a decimal positive number", () => {
		expect(parseScaleSetting("2.5")).toBe(2.5);
	});

	it('returns "auto" for "0" (zero is not a valid scale)', () => {
		expect(parseScaleSetting("0")).toBe("auto");
	});

	it('returns "auto" for a negative number string', () => {
		expect(parseScaleSetting("-3")).toBe("auto");
	});

	it('returns "auto" for non-numeric garbage', () => {
		expect(parseScaleSetting("banana")).toBe("auto");
	});
});

// ----------------------------------------------------------------------------
// parseLaneHeightSetting
// ----------------------------------------------------------------------------

describe("parseLaneHeightSetting", () => {
	it("returns 0 for empty string", () => {
		expect(parseLaneHeightSetting("")).toBe(0);
	});

	it("returns 0 for whitespace-only input", () => {
		expect(parseLaneHeightSetting("  ")).toBe(0);
	});

	it("returns the integer for a positive integer string", () => {
		expect(parseLaneHeightSetting("40")).toBe(40);
	});

	it("truncates decimals (floor)", () => {
		expect(parseLaneHeightSetting("45.9")).toBe(45);
	});

	it("returns 0 for zero", () => {
		expect(parseLaneHeightSetting("0")).toBe(0);
	});

	it("returns 0 for a negative number string", () => {
		expect(parseLaneHeightSetting("-10")).toBe(0);
	});

	it("returns 0 for non-numeric garbage", () => {
		expect(parseLaneHeightSetting("abc")).toBe(0);
	});
});

// ----------------------------------------------------------------------------
// isRecognizedScaleInput / isRecognizedLaneHeightInput
// ----------------------------------------------------------------------------

describe("isRecognizedScaleInput", () => {
	it("accepts empty, auto, fit, and positive numbers", () => {
		expect(isRecognizedScaleInput("")).toBe(true);
		expect(isRecognizedScaleInput("  ")).toBe(true);
		expect(isRecognizedScaleInput("auto")).toBe(true);
		expect(isRecognizedScaleInput("AUTO")).toBe(true);
		expect(isRecognizedScaleInput("fit")).toBe(true);
		expect(isRecognizedScaleInput("FIT")).toBe(true);
		expect(isRecognizedScaleInput("5")).toBe(true);
		expect(isRecognizedScaleInput("2.5")).toBe(true);
	});

	it("rejects zero, negative numbers, and garbage", () => {
		expect(isRecognizedScaleInput("0")).toBe(false);
		expect(isRecognizedScaleInput("-3")).toBe(false);
		expect(isRecognizedScaleInput("banana")).toBe(false);
	});
});

describe("isRecognizedLaneHeightInput", () => {
	it("accepts empty and positive integers", () => {
		expect(isRecognizedLaneHeightInput("")).toBe(true);
		expect(isRecognizedLaneHeightInput("  ")).toBe(true);
		expect(isRecognizedLaneHeightInput("40")).toBe(true);
		expect(isRecognizedLaneHeightInput("40.0")).toBe(true);
	});

	it("rejects decimals, which parseLaneHeightSetting floors (#550)", () => {
		expect(isRecognizedLaneHeightInput("40.5")).toBe(false);
		expect(isRecognizedLaneHeightInput("45.9")).toBe(false);
		expect(isRecognizedLaneHeightInput("0.5")).toBe(false);
		expect(parseLaneHeightSetting("40.5")).toBe(40);
	});

	it("accepts `0`, which the setting documents as the renderer default", () => {
		expect(isRecognizedLaneHeightInput("0")).toBe(true);
		expect(isRecognizedLaneHeightInput(" 0 ")).toBe(true);
		// It resolves to the same value as an empty field, so no correction is due.
		expect(parseLaneHeightSetting("0")).toBe(0);
		expect(parseLaneHeightSetting("")).toBe(0);
	});

	it("rejects negative numbers and garbage", () => {
		expect(isRecognizedLaneHeightInput("-10")).toBe(false);
		expect(isRecognizedLaneHeightInput("abc")).toBe(false);
	});
});

// ----------------------------------------------------------------------------
// extractFenceBody
// ----------------------------------------------------------------------------

describe("extractFenceBody", () => {
	const lines = ["```tdsl", "timeline {}", "lane a {}", "```"];

	it("returns the body lines joined by newline", () => {
		expect(extractFenceBody(lines, 0, 3)).toBe("timeline {}\nlane a {}");
	});

	it("returns empty string when the fence has no body", () => {
		expect(extractFenceBody(["```tdsl", "```"], 0, 1)).toBe("");
	});

	it("returns a single-line body without a trailing newline", () => {
		expect(extractFenceBody(["```tdsl", "timeline {}", "```"], 0, 2)).toBe(
			"timeline {}",
		);
	});

	it("strips a callout prefix from every body line (#251)", () => {
		const lines = ["> ```tdsl", "> timeline {}", "> lane a {}", "> ```"];
		expect(extractFenceBody(lines, 0, 3, "> ")).toBe("timeline {}\nlane a {}");
	});

	it("strips a list-indent prefix from every body line (#251)", () => {
		const lines = ["  ```tdsl", "  timeline {}", "  ```"];
		expect(extractFenceBody(lines, 0, 2, "  ")).toBe("timeline {}");
	});

	it("strips nested quote markers spaced differently from the open line (#393)", () => {
		const lines = ["> > ~~~tdsl", ">> timeline {}", ">>lane a {}", "> > ~~~"];
		expect(extractFenceBody(lines, 0, 3, "> > ")).toBe(
			"timeline {}\nlane a {}",
		);
	});

	it("strips a tab-indented body line by columns (#347)", () => {
		const lines = ["-\t```tdsl", "\ttimeline {}", "\t```"];
		expect(extractFenceBody(lines, 0, 2, "    ")).toBe("timeline {}");
	});

	it("strips a bare blank callout line using the prefix without trailing whitespace (#251)", () => {
		const lines = ["> ```tdsl", "> timeline {}", ">", "> lane a {}", "> ```"];
		expect(extractFenceBody(lines, 0, 4, "> ")).toBe(
			"timeline {}\n\nlane a {}",
		);
	});
});

// ----------------------------------------------------------------------------
// fenceBodyRange
// ----------------------------------------------------------------------------

describe("fenceBodyRange", () => {
	it("returns from = openLine+1, ch=0 and to = closeLine, ch=0", () => {
		expect(fenceBodyRange(2, 7)).toEqual({
			from: { line: 3, ch: 0 },
			to: { line: 7, ch: 0 },
		});
	});

	it("works when openLine is 0", () => {
		expect(fenceBodyRange(0, 5)).toEqual({
			from: { line: 1, ch: 0 },
			to: { line: 5, ch: 0 },
		});
	});
});

// ----------------------------------------------------------------------------
// ensureTrailingNewline
// ----------------------------------------------------------------------------

describe("ensureTrailingNewline", () => {
	it("adds a newline when the text has none", () => {
		expect(ensureTrailingNewline("hello")).toBe("hello\n");
	});

	it("does not add a second newline when one already exists", () => {
		expect(ensureTrailingNewline("hello\n")).toBe("hello\n");
	});

	it("handles empty string by adding a newline", () => {
		expect(ensureTrailingNewline("")).toBe("\n");
	});

	it("preserves internal newlines", () => {
		expect(ensureTrailingNewline("a\nb\nc")).toBe("a\nb\nc\n");
	});
});

// ----------------------------------------------------------------------------
// debounce
// ----------------------------------------------------------------------------

describe("debounce", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("collapses rapid successive calls into a single trailing call", () => {
		vi.useFakeTimers();
		const fn = vi.fn();
		const debounced = debounce(fn, 400);

		debounced("a");
		vi.advanceTimersByTime(100);
		debounced("b");
		vi.advanceTimersByTime(100);
		debounced("c");

		expect(fn).not.toHaveBeenCalled();

		vi.advanceTimersByTime(400);

		expect(fn).toHaveBeenCalledTimes(1);
		expect(fn).toHaveBeenCalledWith("c");
	});

	it("calls fn again after the wait elapses between separate bursts", () => {
		vi.useFakeTimers();
		const fn = vi.fn();
		const debounced = debounce(fn, 400);

		debounced("first");
		vi.advanceTimersByTime(400);
		expect(fn).toHaveBeenCalledTimes(1);

		debounced("second");
		vi.advanceTimersByTime(400);
		expect(fn).toHaveBeenCalledTimes(2);
		expect(fn).toHaveBeenLastCalledWith("second");
	});

	it("cancel() drops a pending call (plugin unload path)", () => {
		vi.useFakeTimers();
		const fn = vi.fn();
		const debounced = debounce(fn, 400);

		debounced("a");
		debounced.cancel();
		vi.advanceTimersByTime(1000);

		expect(fn).not.toHaveBeenCalled();
	});

	it("cancel() is a no-op when nothing is pending", () => {
		vi.useFakeTimers();
		const fn = vi.fn();
		const debounced = debounce(fn, 400);

		debounced.cancel();
		vi.advanceTimersByTime(1000);
		expect(fn).not.toHaveBeenCalled();

		// The wrapper stays usable after a cancel.
		debounced("a");
		vi.advanceTimersByTime(400);
		expect(fn).toHaveBeenCalledTimes(1);
		expect(fn).toHaveBeenCalledWith("a");
	});

	it("flush() runs the pending call immediately with the latest args", () => {
		vi.useFakeTimers();
		const fn = vi.fn();
		const debounced = debounce(fn, 400);

		debounced("a");
		debounced("b");
		debounced.flush();

		expect(fn).toHaveBeenCalledTimes(1);
		expect(fn).toHaveBeenCalledWith("b");

		// The timer is consumed, so no trailing call follows.
		vi.advanceTimersByTime(1000);
		expect(fn).toHaveBeenCalledTimes(1);
	});

	it("flush() is a no-op when nothing is pending", () => {
		vi.useFakeTimers();
		const fn = vi.fn();
		const debounced = debounce(fn, 400);

		debounced.flush();
		expect(fn).not.toHaveBeenCalled();

		debounced("a");
		vi.advanceTimersByTime(400);
		debounced.flush();
		expect(fn).toHaveBeenCalledTimes(1);
	});
});

// ----------------------------------------------------------------------------
// Deferred scale-setting validation (settings tab behaviour)
// ----------------------------------------------------------------------------

describe("commitScaleInput", () => {
	it("keeps recognized values without a correction", () => {
		expect(commitScaleInput("fit")).toEqual({ value: "fit", correction: null });
		expect(commitScaleInput("auto")).toEqual({
			value: "auto",
			correction: null,
		});
		expect(commitScaleInput("")).toEqual({ value: "auto", correction: null });
		expect(commitScaleInput(" 120 ")).toEqual({ value: 120, correction: null });
	});

	it("reports the field rewrite and notice for an unrecognized value", () => {
		expect(commitScaleInput("abc")).toEqual({
			value: "auto",
			correction: {
				fieldValue: "auto",
				notice:
					'Timeline DSL: "abc" is not a valid scale value. Reset to "auto".',
			},
		});
	});

	it("reports a correction for the prefixes of `fit`", () => {
		// Not a bug in itself — it is why the settings tab must not run this per
		// keystroke. See the debounce test below.
		expect(commitScaleInput("f").correction).not.toBeNull();
		expect(commitScaleInput("fi").correction).not.toBeNull();
	});
});

describe("scale setting committed after debounce", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("lets `fit` be typed one character at a time without resetting", () => {
		vi.useFakeTimers();
		// Stands in for the settings tab: the field value plus the debounced
		// commit wired exactly as TdslSettingTab wires it.
		let fieldValue = "";
		const notices: string[] = [];
		const commit = debounce((raw: string) => {
			const { correction } = commitScaleInput(raw);
			if (correction) {
				fieldValue = correction.fieldValue;
				notices.push(correction.notice);
			}
		}, 400);

		for (const raw of ["f", "fi", "fit"]) {
			fieldValue = raw;
			commit(raw);
			vi.advanceTimersByTime(50);
		}
		vi.advanceTimersByTime(400);

		expect(fieldValue).toBe("fit");
		expect(notices).toEqual([]);
	});

	it("still corrects an input that is invalid once typing stops", () => {
		vi.useFakeTimers();
		let fieldValue = "";
		const notices: string[] = [];
		const commit = debounce((raw: string) => {
			const { correction } = commitScaleInput(raw);
			if (correction) {
				fieldValue = correction.fieldValue;
				notices.push(correction.notice);
			}
		}, 400);

		fieldValue = "abc";
		commit("abc");
		vi.advanceTimersByTime(400);

		expect(fieldValue).toBe("auto");
		expect(notices).toEqual([
			'Timeline DSL: "abc" is not a valid scale value. Reset to "auto".',
		]);
	});
});

// ---------------------------------------------------------------------------
// planFenceTransform
// ---------------------------------------------------------------------------

describe("planFenceTransform", () => {
	const block = ["text", "```tdsl", "timeline {}", "```", "more"];
	const identity = (body: string) => body;
	const upper = (body: string) => body.toUpperCase();

	it("reports the cursor being outside any tdsl block", () => {
		expect(planFenceTransform(block, 0, upper, "format")).toEqual({
			kind: "error",
			message: "Timeline DSL: Cursor is not inside a tdsl block.",
		});
	});

	it("reports an unterminated block", () => {
		const lines = ["```tdsl", "timeline {}"];
		expect(planFenceTransform(lines, 1, upper, "format")).toEqual({
			kind: "error",
			message:
				"Timeline DSL: Could not find the closing fence of the tdsl block.",
		});
	});

	it("does not replace list-marker indented code, only a real fence (#596)", () => {
		const code = ["-     ~~~tdsl", "      timeline {}", "      ~~~"];
		expect(planFenceTransform(code, 1, upper, "format").kind).toBe("error");
		const fenced = ["- ~~~tdsl", "  timeline {}", "  ~~~"];
		expect(planFenceTransform(fenced, 1, upper, "format").kind).toBe("replace");
	});

	it("turns a thrown transform into a labelled error message", () => {
		const throwing = () => {
			// The WASM entry points throw a bare string, not an Error.
			throw "unexpected token";
		};
		expect(planFenceTransform(block, 2, throwing, "lint fix")).toEqual({
			kind: "error",
			message: "Timeline DSL lint fix error:\nunexpected token",
		});
	});

	it("does not run the transform when the fence is not found", () => {
		let calls = 0;
		planFenceTransform(
			block,
			0,
			(body) => {
				calls++;
				return body;
			},
			"format",
		);
		expect(calls).toBe(0);
	});

	it("plans a replacement covering exactly the block body", () => {
		expect(planFenceTransform(block, 2, upper, "format")).toEqual({
			kind: "replace",
			text: "TIMELINE {}\n",
			from: { line: 2, ch: 0 },
			to: { line: 3, ch: 0 },
		});
	});

	it("passes the joined body to the transform, fences excluded", () => {
		const lines = ["```tdsl", "a", "b", "```"];
		let seen: string | null = null;
		planFenceTransform(
			lines,
			1,
			(body) => {
				seen = body;
				return body;
			},
			"format",
		);
		expect(seen).toBe("a\nb");
	});

	it("skips the write when the transform changes nothing", () => {
		expect(planFenceTransform(block, 2, identity, "format")).toEqual({
			kind: "noop",
		});
	});

	it("skips the write regardless of a trailing blank line in the body", () => {
		// `extractFenceBody` joins lines, so the body carries a trailing newline
		// only when its last line is blank. Both shapes must be recognized as
		// unchanged (#221).
		const lines = ["```tdsl", "timeline {}", "", "```"];
		expect(planFenceTransform(lines, 1, identity, "format")).toEqual({
			kind: "noop",
		});
	});

	it("treats a transform that only appends a trailing newline as unchanged", () => {
		expect(
			planFenceTransform(block, 2, (body) => `${body}\n`, "format"),
		).toEqual({ kind: "noop" });
	});

	it("still plans a replacement when the transform adds a blank line", () => {
		expect(
			planFenceTransform(block, 2, (body) => `${body}\n\n`, "format"),
		).toEqual({
			kind: "replace",
			text: "timeline {}\n\n",
			from: { line: 2, ch: 0 },
			to: { line: 3, ch: 0 },
		});
	});

	it("plans a replacement when the transform empties the body", () => {
		expect(planFenceTransform(block, 2, () => "", "format")).toEqual({
			kind: "replace",
			text: "\n",
			from: { line: 2, ch: 0 },
			to: { line: 3, ch: 0 },
		});
	});

	it("appends a trailing newline so the closing fence keeps its own line", () => {
		const plan = planFenceTransform(block, 2, () => "timeline { }", "format");
		expect(plan).toEqual({
			kind: "replace",
			text: "timeline { }\n",
			from: { line: 2, ch: 0 },
			to: { line: 3, ch: 0 },
		});
	});

	it("does not double the newline when the transform already ends with one", () => {
		const plan = planFenceTransform(block, 2, () => "timeline { }\n", "format");
		expect(plan).toMatchObject({ kind: "replace", text: "timeline { }\n" });
	});

	it("handles an empty block body", () => {
		const lines = ["```tdsl", "```"];
		expect(planFenceTransform(lines, 0, upper, "format")).toEqual({
			kind: "error",
			message: "Timeline DSL: Cursor is not inside a tdsl block.",
		});
	});

	it("passes the body to the transform with the callout prefix stripped (#251)", () => {
		const lines = ["> ```tdsl", "> timeline {}", "> ```"];
		let seen: string | null = null;
		planFenceTransform(
			lines,
			1,
			(body) => {
				seen = body;
				return body;
			},
			"format",
		);
		expect(seen).toBe("timeline {}");
	});

	it("restores the callout prefix onto every transformed body line (#251)", () => {
		const lines = ["> ```tdsl", "> timeline {}", "> lane a {}", "> ```"];
		expect(planFenceTransform(lines, 1, upper, "format")).toEqual({
			kind: "replace",
			text: "> TIMELINE {}\n> LANE A {}\n",
			from: { line: 1, ch: 0 },
			to: { line: 3, ch: 0 },
		});
	});

	it("strips nested quote markers spaced differently from the open line and restores the open prefix (#393)", () => {
		const lines = ["> > ~~~tdsl", ">> timeline {}", "> > ~~~"];
		expect(planFenceTransform(lines, 1, upper, "format")).toEqual({
			kind: "replace",
			text: "> > TIMELINE {}\n",
			from: { line: 1, ch: 0 },
			to: { line: 2, ch: 0 },
		});
	});

	it("keeps the quote of a fence opened right after a list marker (#520)", () => {
		const lines = ["- > ~~~tdsl", "  > timeline {}", "  > ~~~"];
		expect(planFenceTransform(lines, 1, upper, "format")).toEqual({
			kind: "replace",
			text: "  > TIMELINE {}\n",
			from: { line: 1, ch: 0 },
			to: { line: 2, ch: 0 },
		});
	});

	it("strips and restores the prefix of an inner quote on a list line (#656)", () => {
		const lines = ["> - > ~~~tdsl", ">   > timeline {}", ">   > ~~~"];
		expect(planFenceTransform(lines, 1, upper, "format")).toEqual({
			kind: "replace",
			text: ">   > TIMELINE {}\n",
			from: { line: 1, ch: 0 },
			to: { line: 2, ch: 0 },
		});
	});

	it("restores the list-indent prefix onto every transformed body line (#251)", () => {
		const lines = ["  ```tdsl", "  timeline {}", "  ```"];
		expect(planFenceTransform(lines, 1, upper, "format")).toEqual({
			kind: "replace",
			text: "  TIMELINE {}\n",
			from: { line: 1, ch: 0 },
			to: { line: 2, ch: 0 },
		});
	});

	it("still detects a callout block as unchanged when the transform is a no-op (#251)", () => {
		const lines = ["> ```tdsl", "> timeline {}", "> ```"];
		expect(planFenceTransform(lines, 1, identity, "format")).toEqual({
			kind: "noop",
		});
	});

	it("reaches a top-level block after an unclosed quoted fence (#304)", () => {
		const lines = ["> ~~~js", "> example", "", "~~~tdsl", "first", "~~~"];
		expect(planFenceTransform(lines, 4, upper, "format")).toEqual({
			kind: "replace",
			text: "FIRST\n",
			from: { line: 4, ch: 0 },
			to: { line: 5, ch: 0 },
		});
	});

	it("resolves the block the cursor is in, not the first one in the note", () => {
		const lines = ["```tdsl", "first", "```", "", "```tdsl", "second", "```"];
		expect(planFenceTransform(lines, 5, upper, "format")).toEqual({
			kind: "replace",
			text: "SECOND\n",
			from: { line: 5, ch: 0 },
			to: { line: 6, ch: 0 },
		});
	});
});
