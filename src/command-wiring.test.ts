import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import mainSource from "./main.ts?raw";
import {
	filterTemplates,
	renderTemplateInsertion,
	type TimelineTemplate,
} from "./templates";
import {
	DEFAULT_SETTINGS,
	planFenceTransform,
	sanitizeSettings,
} from "./utils";

/**
 * The three editor commands live in `src/main.ts`, which cannot be imported in
 * a unit test. Slice the plugin class and the command helpers out of the source
 * and inject their free dependencies (same technique as
 * `main-settings-load.test.ts`).
 */
const commandSource = `${mainSource
	.slice(
		mainSource.indexOf("export default class TimelineDslPlugin"),
		mainSource.indexOf("class TdslSettingTab"),
	)
	.replace("export default ", "")}
${mainSource.slice(mainSource.indexOf("class TemplateSuggestModal"))}
return TimelineDslPlugin;`;

type Command = {
	id: string;
	editorCallback: (editor: unknown) => unknown;
};

type Position = { line: number; ch: number };

function fakeEditor(doc: string, cursor: Position) {
	const lines = doc.split("\n");
	return {
		lineCount: () => lines.length,
		getLine: (n: number) => lines[n],
		getValue: () => doc,
		getCursor: () => cursor,
		replaceRange: vi.fn(),
	};
}

async function setup() {
	const { code } = transformSync(commandSource, {
		loader: "ts",
		target: "es2022",
	});

	const commands = new Map<string, Command>();
	const modals: {
		getSuggestions: (query: string) => TimelineTemplate[];
		renderSuggestion: (template: TimelineTemplate, el: unknown) => void;
		onChooseSuggestion: (template: TimelineTemplate) => void;
	}[] = [];
	const notices: string[] = [];
	const ensureWasm = vi.fn(async () => {});
	const logError = vi.fn();
	// Distinct outputs, so swapping the two WASM calls is observable.
	const format_source = vi.fn((_: string) => "formatted\n");
	const lint_fix_source = vi.fn((_: string) => "lint fixed\n");

	const deps = {
		Plugin: class {
			app = {};
			loadData = async () => null;
			addSettingTab() {}
			registerMarkdownCodeBlockProcessor() {}
			registerEditorExtension() {}
			addCommand(command: Command) {
				commands.set(command.id, command);
			}
		},
		SuggestModal: class {
			setPlaceholder() {}
			open() {
				modals.push(this as unknown as (typeof modals)[number]);
			}
		},
		Notice: class {
			constructor(message: string) {
				notices.push(message);
			}
		},
		TdslSettingTab: class {},
		tdslEditorHighlight: [],
		DEFAULT_SETTINGS,
		sanitizeSettings,
		planFenceTransform,
		renderTemplateInsertion,
		filterTemplates,
		ensureWasm,
		logError,
		format_source,
		lint_fix_source,
	};
	const Plugin = new Function(...Object.keys(deps), code)(
		...Object.values(deps),
	);
	await new Plugin().onload();

	const run = async (id: string, editor: unknown) => {
		const command = commands.get(id);
		if (!command) throw new Error(`command not registered: ${id}`);
		await command.editorCallback(editor);
	};

	return {
		run,
		modals,
		notices,
		ensureWasm,
		logError,
		format_source,
		lint_fix_source,
	};
}

const DOC = '```tdsl\ntimeline "Rome" {}\n```';
const IN_BLOCK: Position = { line: 1, ch: 0 };
const BODY_RANGE = [
	{ line: 1, ch: 0 },
	{ line: 2, ch: 0 },
] as const;

describe.each([
	{
		id: "format-tdsl-block",
		used: "format_source",
		unused: "lint_fix_source",
		written: "formatted\n",
		applied: "✔ Formatted the Timeline DSL block.",
		noop: "✔ Formatted the Timeline DSL block.",
		errorLabel: "format",
		initLog: "renderer initialization (format)",
	},
	{
		id: "lint-fix-tdsl-block",
		used: "lint_fix_source",
		unused: "format_source",
		written: "lint fixed\n",
		applied: "✔ Fixed lint issues in the Timeline DSL block.",
		noop: "Timeline DSL: No automatically fixable lint issues found.",
		errorLabel: "lint fix",
		initLog: "renderer initialization (lint fix)",
	},
] as const)("command $id (#740)", (c) => {
	it("writes the result of its own WASM function over the block body", async () => {
		const t = await setup();
		const editor = fakeEditor(DOC, IN_BLOCK);

		await t.run(c.id, editor);

		// The second call is the re-parse of the result before writing (#640).
		expect(t[c.used].mock.calls).toEqual([['timeline "Rome" {}'], [c.written]]);
		expect(t[c.unused]).not.toHaveBeenCalled();
		expect(editor.replaceRange.mock.calls).toEqual([
			[c.written, ...BODY_RANGE],
		]);
		expect(t.notices).toEqual([c.applied]);
	});

	it("does not write when the block is unchanged", async () => {
		const t = await setup();
		t[c.used].mockImplementation((body) => body);
		const editor = fakeEditor(DOC, IN_BLOCK);

		await t.run(c.id, editor);

		expect(editor.replaceRange).not.toHaveBeenCalled();
		expect(t.notices).toEqual([c.noop]);
	});

	it("reports a transform error without writing", async () => {
		const t = await setup();
		t[c.used].mockImplementation(() => {
			throw "parse failed";
		});
		const editor = fakeEditor(DOC, IN_BLOCK);

		await t.run(c.id, editor);

		expect(editor.replaceRange).not.toHaveBeenCalled();
		expect(t.notices).toEqual([
			`Timeline DSL ${c.errorLabel} error:\nparse failed`,
		]);
	});

	it("reports a failed renderer initialization without editing", async () => {
		const t = await setup();
		const error = new Error("no wasm");
		t.ensureWasm.mockRejectedValue(error);
		const editor = fakeEditor(DOC, IN_BLOCK);

		await t.run(c.id, editor);

		expect(t[c.used]).not.toHaveBeenCalled();
		expect(editor.replaceRange).not.toHaveBeenCalled();
		expect(t.logError).toHaveBeenCalledWith(c.initLog, error);
		expect(t.notices).toEqual([
			"Timeline DSL: Could not initialize the renderer.",
		]);
	});
});

describe("command insert-timeline-template (#740)", () => {
	const template = filterTemplates("")[0];

	async function choose(doc: string, cursor: Position) {
		const t = await setup();
		const editor = fakeEditor(doc, cursor);
		await t.run("insert-timeline-template", editor);
		expect(t.modals).toHaveLength(1);
		t.modals[0].onChooseSuggestion(template);
		return { t, editor };
	}

	it("inserts the chosen template at the cursor", async () => {
		const cursor = { line: 0, ch: 0 };
		const { t, editor } = await choose("", cursor);

		const text = renderTemplateInsertion(template, fakeEditor("", cursor));
		expect(text).not.toBeNull();
		expect(editor.replaceRange.mock.calls).toEqual([[text, cursor]]);
		expect(t.notices).toEqual([`✔ Inserted the "${template.name}" template.`]);
	});

	async function openPicker() {
		const t = await setup();
		await t.run("insert-timeline-template", fakeEditor("", { line: 0, ch: 0 }));
		expect(t.modals).toHaveLength(1);
		return t.modals[0];
	}

	it("narrows the picker by the typed query (#854)", async () => {
		const modal = await openPicker();
		const all = filterTemplates("");
		const target = all[all.length - 1];

		const suggestions = modal.getSuggestions(target.name);

		expect(suggestions).toContain(target);
		expect(suggestions.length).toBeLessThan(all.length);
		expect(modal.getSuggestions("no such template")).toEqual([]);
	});

	it("shows the name and the description of a suggestion (#854)", async () => {
		const modal = await openPicker();
		const createDiv = vi.fn();

		modal.renderSuggestion(template, { createDiv });

		expect(createDiv.mock.calls).toEqual([
			[{ text: template.name }],
			[{ text: template.description, cls: "tdsl-template-suggestion-desc" }],
		]);
	});

	it("does not write where a block cannot be inserted", async () => {
		const { t, editor } = await choose("```js\n\n```", { line: 1, ch: 0 });

		expect(editor.replaceRange).not.toHaveBeenCalled();
		expect(t.notices).toEqual([
			expect.stringContaining("the cursor is inside a code block"),
		]);
	});
});
