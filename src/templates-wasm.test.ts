import { readFileSync } from "node:fs";
import * as wasm from "@keroway/tdsl-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { populateRenderOptions } from "./render-options";
import { TIMELINE_TEMPLATES } from "./templates";
import {
	parseDiagnostics,
	parseLintIssues,
	parseRenderDirectives,
	resolveRenderOptions,
} from "./utils";

// 組み込みテンプレートが、同梱している WASM で診断なく描画できることを検査する（#736）。
// templates.test.ts の静的検査では、意味エラーや描画失敗を検出できない。

beforeAll(async () => {
	const bytes = readFileSync(
		new URL(
			"../node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm",
			import.meta.url,
		),
	);
	await wasm.default({ module_or_path: bytes });
});

describe.each(TIMELINE_TEMPLATES.map((t) => [t.id, t.body] as const))(
	"テンプレート %s (#736)",
	(_, body) => {
		// 雛形は利用者がそのまま使うので、error だけでなく warning も許容しない。
		it("check_source の診断がない", () => {
			expect(parseDiagnostics(wasm.check_source(body))).toEqual([]);
		});

		// プレビューは描画後に lint_source を実行して指摘を図の下に出すので、挿入直後に警告が出ないことを固定する（#835）。
		it("lint_source の指摘がない", () => {
			expect(parseLintIssues(wasm.lint_source(body))).toEqual([]);
		});

		it("描画指定を反映して SVG になる", () => {
			const r = resolveRenderOptions(parseRenderDirectives(body));
			// render が opts の所有権を引き取るので、ここでは free しない。
			const svg = wasm.render_svg_from_source_with_options(
				body,
				r.scale,
				populateRenderOptions(() => new wasm.JsRenderOptions(), r),
			);
			expect(svg).toContain("<svg");
		});
	},
);
