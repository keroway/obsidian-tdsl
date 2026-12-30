import { describe, expect, it } from "vitest";
import { listTdslFenceRanges } from "./fence";
import {
	filterTemplates,
	renderTemplateInsertion,
	renderTemplateSnippet,
	TIMELINE_TEMPLATES,
} from "./templates";
import {
	collectIgnoredDirectives,
	parseRenderDirectives,
	resolveRenderOptions,
} from "./utils";

describe("TIMELINE_TEMPLATES", () => {
	it("offers several templates with unique ids", () => {
		expect(TIMELINE_TEMPLATES.length).toBeGreaterThanOrEqual(3);
		const ids = TIMELINE_TEMPLATES.map((t) => t.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("gives every template a name and a description for the picker", () => {
		for (const t of TIMELINE_TEMPLATES) {
			expect(t.name.length).toBeGreaterThan(0);
			expect(t.description.length).toBeGreaterThan(0);
		}
	});

	// The bodies are inserted verbatim into user notes, so a broken one only
	// surfaces as a render error after the fact. These pin the DSL invariants
	// documented in CLAUDE.md that are cheap to check statically.
	it("declares a timeline block with unit and range in every body", () => {
		for (const t of TIMELINE_TEMPLATES) {
			expect(t.body, t.id).toMatch(/timeline\s+"/);
			expect(t.body, t.id).toMatch(/unit\s+\w+;/);
			expect(t.body, t.id).toMatch(/range\s+\S+\.\.\S+;/);
		}
	});

	it("never uses the `start to end` range form", () => {
		for (const t of TIMELINE_TEMPLATES) {
			expect(t.body, t.id).not.toMatch(/\d\s+to\s+\d/);
		}
	});

	it("terminates every span / event / event_range with a trailing `;`", () => {
		for (const t of TIMELINE_TEMPLATES) {
			// Each such statement ends with its block; the `}` must be followed by `;`.
			const statements = t.body.match(
				/^\s*(?:span|event|event_range)\b[\s\S]*?\}(.?)/gm,
			);
			expect(statements, t.id).not.toBeNull();
			for (const s of statements ?? []) {
				// `trimEnd` needs lib ES2019; this file targets ES2018.
				expect(
					s.replace(/\s+$/, "").endsWith("};"),
					`${t.id}: ${s.trim()}`,
				).toBe(true);
			}
		}
	});

	it("does not put a trailing `;` on lane / group declarations", () => {
		for (const t of TIMELINE_TEMPLATES) {
			for (const line of t.body.split("\n")) {
				if (/^\s*(lane|group)\b/.test(line)) {
					expect(
						line.replace(/\s+$/, "").endsWith(";"),
						`${t.id}: ${line.trim()}`,
					).toBe(false);
				}
			}
		}
	});
});

// `//!` lines are comments to the compiler, so a lost or misspelled one still
// renders without diagnostics. Pin what each template resolves to (#809).
describe("template render directives (#809)", () => {
	const resolve = (source: string) =>
		resolveRenderOptions(parseRenderDirectives(source));
	const expected: Record<
		string,
		{ grid: string; events: boolean; table: boolean }
	> = {
		history: { grid: "none", events: false, table: false },
		project: { grid: "year", events: true, table: false },
		biography: { grid: "none", events: false, table: false },
		reading: { grid: "none", events: false, table: true },
	};
	const body = (id: string) =>
		TIMELINE_TEMPLATES.find((t) => t.id === id)?.body ?? "";

	it("has an expectation for every template", () => {
		expect(TIMELINE_TEMPLATES.map((t) => t.id)).toEqual(Object.keys(expected));
	});

	it.each(TIMELINE_TEMPLATES)("resolves $id as intended", (t) => {
		expect(collectIgnoredDirectives(t.body)).toEqual([]);
		expect(resolve(t.body)).toMatchObject(expected[t.id] ?? {});
	});

	const directives = [
		["project", "grid"],
		["project", "events"],
		["reading", "table"],
	];

	it.each(directives)("detects a missing line: %s %s", (id, key) => {
		const source = body(id);
		const broken = source.replace(new RegExp(`^//! ${key}:.*\\n`, "m"), "");
		expect(broken).not.toBe(source);
		expect(resolve(broken)).not.toMatchObject(expected[id] ?? {});
	});

	it.each(directives)("detects a misspelled key: %s %s", (id, key) => {
		const source = body(id);
		const broken = source.replace(`//! ${key}:`, `//! ${key}x:`);
		expect(broken).not.toBe(source);
		expect(collectIgnoredDirectives(broken)).toHaveLength(1);
		expect(resolve(broken)).not.toMatchObject(expected[id] ?? {});
	});
});

describe("renderTemplateSnippet", () => {
	it("wraps the body in a tdsl fence", () => {
		const snippet = renderTemplateSnippet(TIMELINE_TEMPLATES[0]);
		expect(snippet.startsWith("```tdsl\n")).toBe(true);
		expect(snippet.endsWith("```\n")).toBe(true);
	});

	it("keeps the body verbatim between the fences", () => {
		const t = TIMELINE_TEMPLATES[0];
		const snippet = renderTemplateSnippet(t);
		expect(snippet).toContain(t.body.replace(/\s+$/, ""));
	});

	// Without this the closing fence would share a line with the DSL, which
	// stops Obsidian recognising the block at all.
	it("separates the closing fence from a body that lacks a trailing newline", () => {
		const snippet = renderTemplateSnippet({
			id: "x",
			name: "x",
			description: "x",
			body: 'timeline "T" { unit year; range 0..1; }',
		});
		expect(snippet).toBe(
			'```tdsl\ntimeline "T" { unit year; range 0..1; }\n```\n',
		);
	});

	it("does not double the newline when the body already ends with one", () => {
		const snippet = renderTemplateSnippet({
			id: "x",
			name: "x",
			description: "x",
			body: 'timeline "T" { unit year; range 0..1; }\n',
		});
		expect(snippet).not.toContain("\n\n```");
	});
});

describe("renderTemplateInsertion", () => {
	const t = TIMELINE_TEMPLATES[0];
	const editorAt = (line: string, ch: number) => ({
		getCursor: () => ({ line: 0, ch }),
		getLine: () => line,
		getValue: () => line,
	});
	const insert = (line: string, ch: number) => {
		const text = renderTemplateInsertion(t, editorAt(line, ch));
		return (line.slice(0, ch) + text + line.slice(ch)).split("\n");
	};
	const insertionAt = (doc: string[], line: number, ch: number) =>
		renderTemplateInsertion(t, {
			getCursor: () => ({ line, ch }),
			getLine: (n) => doc[n] ?? "",
			getValue: () => doc.join("\n"),
		});

	const block = ["text", "```tdsl", "", 'lane "Main" as main {}', "```", ""];

	it.each([
		["a body line", 2, 0],
		["the opening line after column 0", 1, 7],
		["the start of the closing line", 4, 0],
		["the middle of the closing line", 4, 1],
	])("refuses to insert at %s of an existing block", (_name, line, ch) => {
		expect(insertionAt(block, line, ch)).toBeNull();
	});

	it.each([
		["before the block", 0, 0],
		["at column 0 of the opening line", 1, 0],
		["at the end of the closing line", 4, 3],
		["after the block", 5, 0],
	])("inserts %s", (_name, line, ch) => {
		expect(insertionAt(block, line, ch)).not.toBeNull();
	});

	it("refuses to insert inside unclosed, other-language and callout blocks", () => {
		expect(insertionAt(["```tdsl", ""], 1, 0)).toBeNull();
		expect(insertionAt(["~~~js", "", "~~~"], 1, 0)).toBeNull();
		expect(insertionAt(["> ```tdsl", "> ", "> ```"], 1, 2)).toBeNull();
	});

	it("refuses to insert after a marker followed by U+00A0 (#598)", () => {
		const doc = ["~~~tdsl", "body", "~~~ ", "continued", "~~~"];
		expect(insertionAt(doc, 3, 9)).toBeNull();
	});

	// #582: indented code blocks are code blocks too.
	const code = ["    alpha", "", "    beta", "text"];

	it.each([
		["the middle of the first line", code, 0, 7],
		["the indentation of the first line", code, 0, 2],
		["the end of a non-last line", code, 0, 9],
		["a blank line inside the block", code, 1, 0],
		["the start of a later line", code, 2, 0],
		["a line after a heading", ["# H", "    alpha"], 1, 7],
		["a line after a fenced block", ["```", "```", "    alpha"], 2, 7],
		["a quoted block", [">     alpha"], 0, 8],
		["a block inside a list item", ["- item", "", "      alpha"], 2, 8],
		["a line starting with `>`", ["    > alpha"], 0, 9],
		["a list marker line", ["-     alpha"], 0, 9],
		["a line after list marker code", ["-     alpha", "      beta"], 1, 8],
		["a quote that follows a paragraph", ["text", ">     alpha"], 1, 9],
		["a line after a setext heading", ["H", "---", "    alpha"], 2, 7],
		["a line after a `=` heading", ["H", "===", "    alpha"], 2, 7],
		["a line after a thematic break", ["***", "    alpha"], 1, 7],
	])("refuses to insert at %s of indented code", (_name, doc, line, ch) => {
		expect(insertionAt(doc, line, ch)).toBeNull();
	});

	it.each([
		["at column 0 of the first line", code, 0, 0],
		["at the end of the last line", code, 2, 8],
		["into a paragraph after the block", code, 3, 2],
		["into an indented paragraph continuation", ["text", "    more"], 1, 6],
		["into a list item paragraph", ["- item", "", "    more"], 2, 6],
		["on a blank line after the block", ["    alpha", "", "text"], 1, 0],
		["into a quoted paragraph continuation", ["> text", ">     more"], 1, 8],
		["after a lone `=` line", ["", "===", "    more"], 2, 6],
		["into a list item continuation", ["-    item", "     more"], 1, 7],
	])("inserts %s", (_name, doc, line, ch) => {
		expect(insertionAt(doc, line, ch)).not.toBeNull();
	});

	// #589: a snippet inside frontmatter breaks the note's YAML.
	const note = ["---", "title: Demo", "---", "", "text"];

	it.each([
		["before the opening line", note, 0, 0],
		["at the end of the opening line", note, 0, 3],
		["at the end of a property line", note, 1, 11],
		["at the start of the closing line", note, 2, 0],
		["in the middle of the closing line", note, 2, 1],
		["inside frontmatter closed by `...`", ["---", "a: 1", "..."], 1, 4],
	])("refuses to insert %s of frontmatter", (_name, doc, line, ch) => {
		expect(insertionAt(doc, line, ch)).toBeNull();
	});

	it.each([
		["at the end of the closing line", note, 2, 3],
		["on the blank line after frontmatter", note, 3, 0],
		["into the body", note, 4, 4],
		["after an unclosed leading ---", ["---", "text"], 1, 4],
	])("inserts %s", (_name, doc, line, ch) => {
		expect(insertionAt(doc, line, ch)).not.toBeNull();
	});

	// #592: a fence inside a comment or raw HTML is never detected.
	it.each([
		["an Obsidian comment", ["%%", "comment text", "%%", "After"], 1, 12],
		["an HTML comment", ["<!--", "comment text", "-->", "After"], 1, 12],
		["a pre block", ["<pre>", "comment text", "</pre>", "After"], 1, 12],
		["a one-line HTML comment", ["<!-- note -->"], 0, 9],
		["a div block", ["<div>", "text", "</div>"], 1, 4],
	])("refuses to insert inside %s", (_name, doc, line, ch) => {
		expect(insertionAt(doc, line, ch)).toBeNull();
	});

	it.each([
		["with blank lines for delimiters", ["", "comment text", "", "After"], 1],
		["after a closed Obsidian comment", ["%%", "x", "%%", "After"], 3],
		["after a closed HTML comment", ["<!--", "x", "-->", "After"], 3],
		["after a closed pre block", ["<pre>", "x", "</pre>", "After"], 3],
	])("inserts into the body %s", (_name, doc, line) => {
		expect(insertionAt(doc, line, doc[line]?.length ?? 0)).not.toBeNull();
	});

	// #607: an unindented fence would end the list and orphan continuation lines.
	const fenced = (indent: string) =>
		renderTemplateSnippet(t)
			.trimEnd()
			.split("\n")
			.map((l) => (l === "" ? l : indent + l));
	const apply = (doc: string[], line: number, ch: number) => {
		const lines = [...doc];
		const current = lines[line] ?? "";
		lines[line] =
			current.slice(0, ch) + insertionAt(doc, line, ch) + current.slice(ch);
		return lines.join("\n").split("\n");
	};
	const list = ["- first", "- second", "  continued", "- third"];

	it.each([
		["a multi-line item's first line", list, 1, "  "],
		["a continuation line", list, 2, "  "],
		["an ordered item", ["1. one", "2. two", "3. three"], 1, "   "],
		["a nested item", ["- a", "  - b", "  - c"], 1, "    "],
		["a task item", ["- [ ] task", "- next"], 0, "  "],
		["an empty item", ["- ", "- next"], 0, "  "],
	])("indents the fence into %s", (_name, doc, line, indent) => {
		const result = apply(doc, line, doc[line]?.length ?? 0);
		const block = fenced(indent);
		expect(result).toEqual([
			...doc.slice(0, line + 1),
			...block,
			...doc.slice(line + 1),
		]);
		expect(listTdslFenceRanges(result)).toEqual([
			{
				openLine: line + 1,
				closeLine: line + block.length,
				prefix: indent,
			},
		]);
	});

	it("keeps text after the cursor in the list item", () => {
		expect(apply(["- before after", "- next"], 0, 8)).toEqual([
			"- before",
			...fenced("  "),
			"   after",
			"- next",
		]);
	});

	// #618: an unquoted fence would split the quote or callout.
	const quoted = (prefix: string) =>
		renderTemplateSnippet(t)
			.trimEnd()
			.split("\n")
			.map((l) => (l === "" ? prefix.trimEnd() : prefix + l));

	it.each([
		["a quote", ["> Before", "> After"], 0, "> "],
		["a callout", ["> [!note]", "> Keep this in the callout"], 0, "> "],
		["a nested quote", [">> Before", ">> After"], 0, ">> "],
		["a quote without a space", [">Before", ">After"], 0, "> "],
		["a list item in a quote", ["> - first", "> - second"], 0, ">   "],
		[
			"a continuation line of a quoted list item",
			["> - first", ">   continued", "> - second"],
			1,
			">   ",
		],
		["a quote indented into a list item", ["- a", "  > b", "  > c"], 1, "  > "],
		// #652: the quote opens on the list item line.
		["a quote on a list item line", ["- > Before", "  > After"], 0, "  > "],
		["a quote on an ordered item line", ["1. > a", "   > b"], 0, "   > "],
		["a callout on a list item line", ["- > [!note]", "  > a"], 0, "  > "],
		["a list in a quote on a list item line", ["- > - first"], 0, "  >   "],
		["a list item quote inside a quote", ["> - > a", ">   > b"], 0, ">   > "],
		// #661: continuation lines of a child list whose quote opened on an item line.
		[
			"the first line of a child list in a quote on an item line",
			["- > - first", "  >   continued", "  >   last"],
			0,
			"  >   ",
		],
		[
			"a continuation line of a child list in a quote on an item line",
			["- > - first", "  >   continued", "  >   last"],
			1,
			"  >   ",
		],
		[
			"a continuation line under an ordered item line",
			["1. > - first", "   >   continued"],
			1,
			"   >   ",
		],
		// A line short of the outer item's column starts a new quote.
		["a quote after the list item", ["- > - first", ">   text"], 1, "> "],
	])("keeps the fence inside %s", (_name, doc, line, prefix) => {
		const result = apply(doc, line, doc[line]?.length ?? 0);
		const block = quoted(prefix);
		expect(result).toEqual([
			...doc.slice(0, line + 1),
			...block,
			...doc.slice(line + 1),
		]);
		expect(listTdslFenceRanges(result)).toEqual([
			{ openLine: line + 1, closeLine: line + block.length, prefix },
		]);
	});

	// #795: a list marker hidden in a comment opens no item.
	it.each([
		["a hidden list marker", "- item"],
		["the same comment without a marker", "x item"],
	])("does not indent after a comment holding %s", (_name, hidden) => {
		const doc = ["<!--", hidden, "-->", "", "  text"];
		expect(apply(doc, 4, 6)).toEqual([...doc, ...fenced(""), ""]);
	});

	it.each([
		["a list item", ["- item", "", "  text"]],
		[
			"a list item holding a comment",
			["- item", "  <!--", "  - hidden", "  -->", "", "  text"],
		],
	])("keeps the continuation indent in %s", (_name, doc) => {
		const last = doc.length - 1;
		expect(apply(doc, last, 6)).toEqual([...doc, ...fenced("  ")]);
	});

	it("does not indent after a quoted comment holding a list marker", () => {
		const doc = ["> <!--", "> - item", "> -->", ">", ">   text"];
		expect(apply(doc, 4, 8)).toEqual([...doc, ...quoted("> ")]);
	});

	it("stays in the list item before the quote marker on its line", () => {
		expect(apply(["- > Before"], 0, 2)).toEqual([
			"- ",
			...fenced("  "),
			"  > Before",
		]);
	});

	it("keeps text after the cursor in a quote on a list item line", () => {
		expect(apply(["- > before after"], 0, 11)).toEqual([
			"- > before ",
			...quoted("  > "),
			"  > after",
		]);
	});

	it("keeps text after the cursor in the quote", () => {
		expect(apply(["> before after", "> next"], 0, 9)).toEqual([
			"> before ",
			...quoted("> "),
			"> after",
			"> next",
		]);
	});

	it.each([
		["a thematic break", "- - -", 5],
		["a top-level paragraph", "text", 4],
	])("does not indent after %s", (_name, line, ch) => {
		expect(insert(line, ch)[1]).toBe("```tdsl");
	});

	it("inserts the bare snippet at the start of a line", () => {
		expect(renderTemplateInsertion(t, editorAt("before after", 0))).toBe(
			renderTemplateSnippet(t),
		);
		expect(insert("before after", 0)[0]).toBe("```tdsl");
	});

	it("inserts the bare snippet into an empty line", () => {
		expect(renderTemplateInsertion(t, editorAt("", 0))).toBe(
			renderTemplateSnippet(t),
		);
	});

	it("starts the fence on its own line when inserted mid-line", () => {
		const lines = insert("before after", 7);
		expect(lines[0]).toBe("before ");
		expect(lines[1]).toBe("```tdsl");
		expect(lines[lines.length - 1]).toBe("after");
	});

	it("starts the fence on its own line when inserted at the end of a line", () => {
		const lines = insert("before", 6);
		expect(lines[0]).toBe("before");
		expect(lines[1]).toBe("```tdsl");
	});
});

describe("filterTemplates", () => {
	it("returns every template for an empty or whitespace-only query", () => {
		for (const query of ["", "   ", "\t\n"]) {
			expect(filterTemplates(query).map((t) => t.id)).toEqual(
				TIMELINE_TEMPLATES.map((t) => t.id),
			);
		}
	});

	it("does not expose TIMELINE_TEMPLATES itself to the caller", () => {
		const all = filterTemplates("");
		all.length = 0;
		expect(TIMELINE_TEMPLATES.length).toBeGreaterThan(0);
	});

	it("matches a substring of the name, ignoring case", () => {
		const [first] = TIMELINE_TEMPLATES;
		const fragment = first.name.slice(1, 4).toUpperCase();
		expect(filterTemplates(fragment).map((t) => t.id)).toContain(first.id);
	});

	it("matches the description too, not just the name", () => {
		// A word that appears only in the description: matching it proves the
		// description is searched rather than just the name.
		let found: { id: string; word: string } | undefined;
		for (const t of TIMELINE_TEMPLATES) {
			const word = t.description
				.toLowerCase()
				.split(/[^a-z]+/)
				.find((w) => w.length > 4 && !t.name.toLowerCase().includes(w));
			if (word) {
				found = { id: t.id, word };
				break;
			}
		}
		// Guards the fixture: without such a word the assertion proves nothing.
		expect(found).toBeDefined();
		if (!found) return;
		expect(filterTemplates(found.word).map((t) => t.id)).toContain(found.id);
	});

	it("trims the query before matching", () => {
		const [first] = TIMELINE_TEMPLATES;
		expect(filterTemplates(`  ${first.name}  `).map((t) => t.id)).toContain(
			first.id,
		);
	});

	it("does not search the internal id", () => {
		const target = TIMELINE_TEMPLATES.find(
			(t) =>
				!t.name.toLowerCase().includes(t.id) &&
				!t.description.toLowerCase().includes(t.id),
		);
		// Guards the fixture: at least one id must be absent from its own
		// user-visible text for this assertion to mean anything.
		expect(target).toBeDefined();
		if (!target) return;
		expect(filterTemplates(target.id).map((t) => t.id)).not.toContain(
			target.id,
		);
	});

	it("returns an empty list when nothing matches", () => {
		expect(filterTemplates("zzz-no-such-template")).toEqual([]);
	});
});
