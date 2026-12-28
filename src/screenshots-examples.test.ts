import { readFileSync } from "node:fs";
import * as wasm from "@keroway/tdsl-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { parseDiagnostics } from "./utils";

// 撮影ガイドのコピー用サンプルが、同梱している WASM で診断なく通ることを検査する（#791）。

beforeAll(async () => {
	const bytes = readFileSync(
		new URL(
			"../node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm",
			import.meta.url,
		),
	);
	await wasm.default({ module_or_path: bytes });
});

// サンプルは ````markdown に入れ子になっているので、内側の tdsl フェンスだけを拾う。
const examples = Array.from(
	readFileSync(
		new URL("../docs/screenshots.md", import.meta.url),
		"utf8",
	).matchAll(/^```tdsl[ \t]*\n([\s\S]*?)^```[ \t]*$/gm),
	(match) => match[1],
);

describe("docs/screenshots.md の tdsl 例 (#791)", () => {
	it("2 件ある", () => {
		expect(examples).toHaveLength(2);
	});

	// ガイドは「エラー・警告なし」と記載しているので、warning も許容しない。
	it.each(examples.map((source, i) => [i + 1, source] as const))(
		"例 %i の診断がない",
		(_, source) => {
			expect(parseDiagnostics(wasm.check_source(source))).toEqual([]);
		},
	);
});
