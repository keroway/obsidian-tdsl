import { readFileSync } from "node:fs";
import * as wasm from "@keroway/tdsl-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { TIMELINE_TEMPLATES } from "./templates";
import { parseRenderDirectives, planFenceTransform } from "./utils";

beforeAll(() => {
	wasm.initSync({
		module: readFileSync("node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm"),
	});
});

const COMMENTS = [
	"//! theme: dark",
	"// c-line",
	"// c-trailing",
	"/* c-block */",
	"//! grid: year",
	"// c-item",
];

const SOURCE = [
	"//! theme: dark",
	"// c-line",
	'timeline "T" { unit year; range 0..100; } // c-trailing',
	"/* c-block */",
	'lane "Main" as main {}',
	'span main 10..50 "X" {',
	"  //! grid: year",
	"  // c-item",
	"};",
].join("\n");

// A line comment followed by a multi-line block comment in the same item: the
// formatter joins them on one line, leaving `three */` as code.
const BREAKING = [
	'timeline "T" { unit year; range 0..100; }',
	'lane "Main" as main {}',
	'span main 10..50 "X" { // one',
	'  tags ["a"]; /* two',
	"  three */",
	"};",
];

describe.each([
	["format", (s: string) => wasm.format_source(s)],
	["lint fix", (s: string) => wasm.lint_fix_source(s)],
])("%s command with comments (#640)", (label, transform) => {
	const plan = (body: string[]) =>
		planFenceTransform(["```tdsl", ...body, "```"], 1, transform, label);

	it("keeps every comment and //! directive", () => {
		const result = plan(SOURCE.split("\n"));
		if (result.kind !== "replace") throw new Error(result.kind);
		for (const comment of COMMENTS) expect(result.text).toContain(comment);
		expect(parseRenderDirectives(result.text)).toEqual({
			theme: "dark",
			grid: "year",
		});
	});

	it("moves a comment inside an item block after the item", () => {
		const result = plan(SOURCE.split("\n"));
		if (result.kind !== "replace") throw new Error(result.kind);
		expect(result.text.indexOf("// c-item")).toBeGreaterThan(
			result.text.indexOf("};"),
		);
	});

	it("leaves the block unchanged when the result would not parse", () => {
		const result = plan(BREAKING);
		if (result.kind !== "error") throw new Error(result.kind);
		expect(result.message).toContain(
			`Timeline DSL ${label} error: the result would not parse`,
		);
	});

	it("keeps the directives of every built-in template", () => {
		for (const template of TIMELINE_TEMPLATES) {
			const output = transform(template.body);
			expect(parseRenderDirectives(output)).toEqual(
				parseRenderDirectives(template.body),
			);
		}
	});
});
