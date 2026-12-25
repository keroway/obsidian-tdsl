// @vitest-environment happy-dom
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { tdslEditorHighlight } from "./editor-highlight";

/**
 * `ViewPlugin` 本体（`buildDecorations` / `highlightBlock`）を実際の
 * `EditorView` で起動して確かめる（#745）。純関数は editor-highlight.test.ts。
 */

const views: EditorView[] = [];

afterEach(() => {
	for (const view of views.splice(0)) view.destroy();
});

function mount(doc: string): EditorView {
	const view = new EditorView({
		doc,
		extensions: [tdslEditorHighlight],
		parent: document.body,
	});
	views.push(view);
	return view;
}

/** 装飾を「文書上の文字列とクラス」の組にして返す。 */
function highlighted(view: EditorView): { text: string; class: string }[] {
	const plugin = view.plugin(tdslEditorHighlight);
	if (!plugin) throw new Error("tdslEditorHighlight が起動していない");
	const out: { text: string; class: string }[] = [];
	for (const cursor = plugin.decorations.iter(); cursor.value; cursor.next()) {
		out.push({
			text: view.state.sliceDoc(cursor.from, cursor.to),
			class: cursor.value.spec.class,
		});
	}
	return out;
}

const KEYWORD = { text: "timeline", class: "tdsl-tok-keyword" };
const TITLE = { text: '"T"', class: "tdsl-tok-string" };

describe("tdslEditorHighlight", () => {
	it("tdsl ブロックの本文にだけ、期待した文字範囲へクラスを付ける", () => {
		const view = mount('timeline "X"\n```tdsl\ntimeline "T"\n```\ntimeline');

		expect(highlighted(view)).toEqual([KEYWORD, TITLE]);
		// decorations が画面の DOM まで結線されていること。
		expect(
			view.contentDOM.querySelector(".tdsl-tok-keyword")?.textContent,
		).toBe("timeline");
	});

	it("tdsl 以外のフェンスには付けない", () => {
		const view = mount('```ts\ntimeline "T"\n```');

		expect(highlighted(view)).toEqual([]);
	});

	it.each([
		["引用", '> ```tdsl\n> timeline "T"\n> {\n> ```'],
		["リスト内", '- ```tdsl\n  timeline "T"\n  {\n  ```'],
	])(
		"%s内のブロックは接頭辞を除いて解析し、元の位置を装飾する（#405）",
		(_, doc) => {
			const view = mount(doc);

			expect(highlighted(view)).toEqual([
				KEYWORD,
				TITLE,
				{ text: "{", class: "tdsl-tok-punctuation" },
			]);
		},
	);

	it("引用内の `//!` はディレクティブとして着色する（接頭辞を残すと崩れる）", () => {
		const view = mount("> ```tdsl\n> //! theme: dark\n> ```");

		expect(highlighted(view)).toEqual([
			{ text: "//! theme: dark", class: "tdsl-tok-directive" },
		]);
	});

	it("複数ブロックを文書順に装飾し、本文の無いブロックは飛ばす", () => {
		const view = mount(
			'```tdsl\n```\n```tdsl\n\n```\n```tdsl\ntimeline\n```\n> ```tdsl\n> "T"\n> ```',
		);

		expect(highlighted(view)).toEqual([KEYWORD, TITLE]);
	});

	it("本文の編集後に装飾を作り直す", () => {
		const view = mount("```tdsl\n\n```");
		expect(highlighted(view)).toEqual([]);

		view.dispatch({ changes: { from: 8, insert: 'timeline "T"' } });

		expect(highlighted(view)).toEqual([KEYWORD, TITLE]);
	});

	it("選択の移動だけでは装飾を作り直さない", () => {
		const view = mount('```tdsl\ntimeline "T"\n```');
		const before = view.plugin(tdslEditorHighlight)?.decorations;

		view.dispatch({ selection: { anchor: 3 } });

		expect(view.plugin(tdslEditorHighlight)?.decorations).toBe(before);
	});

	// happy-dom では本文の編集が viewport の変化も伴い、片方の条件が消えても
	// 上のテストは通る。update を直接呼んで条件を 1 つずつ確かめる。
	it.each([
		{ docChanged: true, viewportChanged: false },
		{ docChanged: false, viewportChanged: true },
	])("$docChanged / $viewportChanged (doc / viewport) で作り直す", (flags) => {
		const view = mount('```tdsl\ntimeline "T"\n```');
		const plugin = view.plugin(tdslEditorHighlight);
		const before = plugin?.decorations;

		plugin?.update({ ...flags, view } as ViewUpdate);

		expect(plugin?.decorations).not.toBe(before);
		expect(highlighted(view)).toEqual([KEYWORD, TITLE]);
	});
});
