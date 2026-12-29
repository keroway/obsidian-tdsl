import { readFileSync } from "node:fs";
import * as wasm from "@keroway/tdsl-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { populateRenderOptions } from "./render-options";
import {
	collectIgnoredDirectives,
	parseDiagnostics,
	parseRenderDirectives,
	resolveRenderOptions,
} from "./utils";

// README の `tdsl` 完成例が、同梱している WASM でエラーなく描画できることを検査する（#692）。
// `//!` 指定はコンパイラが無視するので、プラグインと同じ解決経路でも照合する（#800）。

const resolve = (source: string) =>
	resolveRenderOptions(parseRenderDirectives(source));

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
			const r = resolve(source);
			// render が opts の所有権を引き取るので、ここでは free しない。
			const svg = wasm.render_svg_from_source_with_options(
				source,
				r.scale,
				populateRenderOptions(() => new wasm.JsRenderOptions(), r),
			);
			expect(svg).toContain("<svg");
		},
	);

	it("無視される `//!` 指定がない (#800)", () => {
		expect(examples.flatMap(collectIgnoredDirectives)).toEqual([]);
	});

	describe("描画オプション例 (#800)", () => {
		const withDirectives = examples.filter((source) => source.includes("//!"));
		const example = withDirectives[0] ?? "";
		const expected = {
			scale: 3,
			grid: "decade",
			orientation: "vertical",
			layout_style: "gantt",
			events: true,
		};

		it("5 項目が指定どおりに解決される", () => {
			expect(withDirectives).toHaveLength(1);
			expect(resolve(example)).toMatchObject(expected);
		});

		it("キーの綴り誤りを検出できる", () => {
			const broken = example.replace("layout_style:", "layout-style:");
			expect(broken).not.toBe(example);
			expect(collectIgnoredDirectives(broken)).toHaveLength(1);
			expect(resolve(broken)).not.toMatchObject(expected);
		});

		it("指定行の欠落を検出できる", () => {
			const broken = example.replace(/^\/\/! scale:.*\n/m, "");
			expect(broken).not.toBe(example);
			expect(resolve(broken)).not.toMatchObject(expected);
		});
	});
});
