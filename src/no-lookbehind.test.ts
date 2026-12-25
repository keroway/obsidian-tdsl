// iOS 16.4 より前の Safari は正規表現の後読みを解析できず、リテラルが1つでも
// 配布物に残るとプラグイン全体が読み込めなくなる（#748）。esbuild は変換しないので
// ソース側で禁止する。コメント内の表記も区別せず検出する。
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const srcDir = new URL("./", import.meta.url);

const productionFiles = readdirSync(srcDir, { recursive: true })
	.map(String)
	.filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));

describe("正規表現の後読み", () => {
	it("テスト以外の src に後読みが無い", () => {
		expect(productionFiles).toContain("utils.ts");
		const offenders = productionFiles.filter((name) =>
			/\(\?<[=!]/.test(readFileSync(new URL(name, srcDir), "utf8")),
		);
		expect(offenders).toStrictEqual([]);
	});
});
