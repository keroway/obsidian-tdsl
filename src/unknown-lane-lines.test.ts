import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	attachUnknownLaneLines,
	type Diagnostic,
	type LintIssue,
	parseDiagnostics,
} from "./utils";

const err = (message: string, line = 0): Diagnostic => ({
	severity: "error",
	message,
	line,
	col: 0,
});
const lint = (code: string, line: number): LintIssue => ({
	code,
	severity: "warning",
	line,
	message: "m",
	fixable: false,
});
const run = (issues: LintIssue[]) => () => JSON.stringify(issues);

describe("attachUnknownLaneLines (#554)", () => {
	it("pairs position-less errors with unknown_lane lint lines in order", () => {
		const out = attachUnknownLaneLines(
			[err("Unknown lane reference: a"), err("Unknown lane reference: b")],
			run([lint("unknown_lane", 3), lint("other", 9), lint("unknown_lane", 5)]),
		);
		expect(out.map((e) => e.line)).toEqual([3, 5]);
	});

	it("leaves errors unchanged when counts do not match", () => {
		const errors = [err("Unknown lane reference: a")];
		expect(attachUnknownLaneLines(errors, run([]))).toBe(errors);
		expect(
			attachUnknownLaneLines(
				errors,
				run([lint("unknown_lane", 3), lint("unknown_lane", 4)]),
			),
		).toBe(errors);
	});

	it("does not run lint for errors that already have a line or other messages", () => {
		const errors = [err("Unknown lane reference: a", 2), err("boom")];
		const out = attachUnknownLaneLines(errors, () => {
			throw new Error("lint must not run");
		});
		expect(out).toBe(errors);
	});

	it("falls back when lint throws or returns invalid JSON", () => {
		const errors = [err("Unknown lane reference: a")];
		expect(
			attachUnknownLaneLines(errors, () => {
				throw new Error("x");
			}),
		).toBe(errors);
		expect(attachUnknownLaneLines(errors, () => "not json")).toBe(errors);
	});
});

describe("with the bundled WASM (#554)", () => {
	it("resolves the line of an unknown lane reference", async () => {
		const wasm = await import("@keroway/tdsl-wasm");
		const bytes = readFileSync(
			new URL(
				"../node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm",
				import.meta.url,
			),
		);
		await wasm.default({ module_or_path: bytes });
		const src =
			'timeline "T" { unit year; range 0..10; }\nlane "L" as main {}\nspan missing 1..2 "Item" {};\n';
		const errors = (parseDiagnostics(wasm.check_source(src)) ?? []).filter(
			(d) => d.severity === "error",
		);
		const out = attachUnknownLaneLines(errors, () => wasm.lint_source(src));
		expect(out).toHaveLength(1);
		expect(out[0].line).toBe(3);
	});
});
