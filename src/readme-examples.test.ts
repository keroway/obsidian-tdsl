import { readFileSync } from "node:fs";
import * as wasm from "@keroway/tdsl-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { parseDiagnostics } from "./utils";

// README の `tdsl` 完成例が、同梱している WASM でエラーなく描画できることを検査する（#692）。

/** `tdsl` 指定のフェンス本文を返す。````markdown に入れ子のものも含める。 */
function tdslFences(markdown: string): string[] {
	const fences = markdown.matchAll(/^```tdsl[ \t]*\n([\s\S]*?)^```[ \t]*$/gm);
	return Array.from(fences, (match) => match[1]);
}

beforeAll(async () => {
	const bytes = readFileSync(
		new URL(
			"../node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm",
			import.meta.url,
		),
	);
	await wasm.default({ module_or_path: bytes });
});

describe.each(["README.md", "README.ja.md"])("%s の tdsl 例 (#692)", (name) => {
	const examples = tdslFences(
		readFileSync(new URL(`../${name}`, import.meta.url), "utf8"),
	);

	it("3 件ある", () => {
		expect(examples).toHaveLength(3);
	});

	it.each(examples.map((source, i) => [i + 1, source] as const))(
		"例 %i はエラーなく SVG になる",
		(_, source) => {
			const diagnostics = parseDiagnostics(wasm.check_source(source));
			expect(diagnostics).not.toBeNull();
			expect(diagnostics?.filter((d) => d.severity === "error")).toEqual([]);
			const svg = wasm.render_svg_from_source_with_options(
				source,
				0,
				new wasm.JsRenderOptions(),
			);
			expect(svg).toContain("<svg");
		},
	);
});
