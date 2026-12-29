// @vitest-environment happy-dom
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tdslEditorHighlight } from "./editor-highlight";

/**
 * 可視範囲の絞り込みと合計 50ms の予算が、実際の解析呼び出しに効くことを
 * 確かめる（#805）。どちらも壊れても装飾結果は変わらないため、
 * `ensureSyntaxTree` の呼び出しを直接観測する。時計と可視範囲は固定し、
 * 実時間には依存させない。
 */

vi.mock("@codemirror/language", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@codemirror/language")>();
	return { ...actual, ensureSyntaxTree: vi.fn(actual.ensureSyntaxTree) };
});

const views: EditorView[] = [];

afterEach(() => {
	for (const view of views.splice(0)) view.destroy();
	vi.restoreAllMocks();
});

const BLOCKS = ["a", "b", "c", "d"].map(
	(name) => `\`\`\`tdsl\n${name}\n\`\`\``,
);
const DOC = BLOCKS.join("\n");

/**
 * マウント後に可視範囲を差し替えて装飾を作り直し、その作り直しで解析に
 * 渡った本文と予算を返す。解析 1 回ごとに時計を `costs` の値へ進める。
 */
function rebuild(
	visibleRanges: { from: number; to: number }[],
	costs: number[] = [],
): { text: string; budget: number | undefined }[] {
	const view = new EditorView({
		doc: DOC,
		extensions: [tdslEditorHighlight],
		parent: document.body,
	});
	views.push(view);
	const plugin = view.plugin(tdslEditorHighlight);
	if (!plugin) throw new Error("tdslEditorHighlight が起動していない");

	let clock = 0;
	const calls: { text: string; budget: number | undefined }[] = [];
	vi.spyOn(performance, "now").mockImplementation(() => clock);
	vi.spyOn(view, "visibleRanges", "get").mockReturnValue(visibleRanges);
	vi.mocked(ensureSyntaxTree).mockImplementation((state, _upto, budget) => {
		calls.push({ text: state.doc.toString(), budget });
		clock = costs[calls.length - 1] ?? clock;
		return null;
	});

	plugin.update({
		docChanged: false,
		viewportChanged: true,
		view,
	} as ViewUpdate);
	return calls;
}

describe("tdslEditorHighlight の解析対象と時間配分", () => {
	it("可視範囲の外のブロックは解析しない", () => {
		const from = DOC.indexOf("\nb\n") + 1;

		expect(rebuild([{ from, to: from + 1 }]).map((c) => c.text)).toEqual(["b"]);
	});

	it("可視範囲がどのブロックにも重ならなければ解析を呼ばない", () => {
		expect(rebuild([{ from: 0, to: 0 }])).toEqual([]);
	});

	it("50ms をブロック間で分け合い、使い切ったら以降を解析しない", () => {
		// 画面外の a を除く b / c / d の開始時点の経過時間は 0 / 20 / 50ms。
		const calls = rebuild(
			[{ from: DOC.indexOf("\nb\n") + 1, to: DOC.length }],
			[20, 50],
		);

		expect(calls).toEqual([
			{ text: "b", budget: 50 },
			{ text: "c", budget: 30 },
		]);
	});
});
