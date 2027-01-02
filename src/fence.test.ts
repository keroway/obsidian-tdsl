import { describe, expect, it } from "vitest";
import {
	containerPrefixAt,
	findTdslFenceAtCursor,
	isInsideCodeBlock,
	listTdslFenceRanges,
} from "./fence";

describe("findTdslFenceAtCursor", () => {
	it("finds a tdsl fence when the cursor is on a body line", () => {
		expect(
			findTdslFenceAtCursor(
				["before", "```tdsl", "timeline {}", "```", "after"],
				2,
			),
		).toEqual({
			status: "found",
			range: { openLine: 1, closeLine: 3, prefix: "" },
		});
	});

	it("does not match normal markdown after a closed tdsl block", () => {
		expect(
			findTdslFenceAtCursor(
				["```tdsl", "timeline {}", "```", "plain markdown"],
				3,
			),
		).toEqual({ status: "not-in-block" });
	});

	it("reports a missing close fence when the cursor is inside an unclosed tdsl block", () => {
		expect(
			findTdslFenceAtCursor(["```tdsl", "timeline {}", "still body"], 2),
		).toEqual({ status: "missing-close" });
	});

	it("ignores non-tdsl code fences", () => {
		expect(
			findTdslFenceAtCursor(["```js", "console.log(1)", "```"], 1),
		).toEqual({ status: "not-in-block" });
	});

	it("does not treat the fence marker lines as block body", () => {
		const lines = ["```tdsl", "timeline {}", "```"];
		expect(findTdslFenceAtCursor(lines, 0)).toEqual({
			status: "not-in-block",
		});
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({
			status: "not-in-block",
		});
	});

	it("finds a tdsl fence nested inside a callout (blockquote prefix)", () => {
		expect(
			findTdslFenceAtCursor(
				["> [!note]", "> ```tdsl", "> timeline {}", "> ```", "after"],
				2,
			),
		).toEqual({
			status: "found",
			range: { openLine: 1, closeLine: 3, prefix: "> " },
		});
	});

	it("finds a tdsl fence nested inside an indented list item", () => {
		expect(
			findTdslFenceAtCursor(
				["- item", "  ```tdsl", "  timeline {}", "  ```", "after"],
				2,
			),
		).toEqual({
			status: "found",
			range: { openLine: 1, closeLine: 3, prefix: "  " },
		});
	});

	it("does not pair a callout-nested open fence with a differently-nested close fence", () => {
		// The close fence here is NOT prefixed with "> ", so it belongs to a
		// different (unclosed, in this snippet) nesting level and must not be
		// treated as the closing fence of the callout-nested block.
		expect(
			findTdslFenceAtCursor(["> ```tdsl", "> timeline {}", "```", "after"], 1),
		).toEqual({ status: "missing-close" });
	});

	it("finds a tilde fence (~~~tdsl)", () => {
		expect(
			findTdslFenceAtCursor(["~~~tdsl", "timeline {}", "~~~", "after"], 1),
		).toEqual({
			status: "found",
			range: { openLine: 0, closeLine: 2, prefix: "" },
		});
	});

	it("does not close a tilde fence with a backtick fence", () => {
		expect(findTdslFenceAtCursor(["~~~tdsl", "timeline {}", "```"], 1)).toEqual(
			{ status: "missing-close" },
		);
	});

	it("finds a fence opened with four or more backticks", () => {
		expect(
			findTdslFenceAtCursor(["````tdsl", "timeline {}", "````"], 1),
		).toEqual({
			status: "found",
			range: { openLine: 0, closeLine: 2, prefix: "" },
		});
	});

	it("treats a shorter fence line inside a longer fence as body", () => {
		// CommonMark: the close fence must be at least as long as the open one,
		// so the ``` line is part of the block body.
		expect(
			findTdslFenceAtCursor(
				["````tdsl", "timeline {}", "```", "still body", "````"],
				3,
			),
		).toEqual({
			status: "found",
			range: { openLine: 0, closeLine: 4, prefix: "" },
		});
	});

	it("accepts a longer close fence than the open fence", () => {
		expect(
			findTdslFenceAtCursor(["```tdsl", "timeline {}", "`````"], 1),
		).toEqual({
			status: "found",
			range: { openLine: 0, closeLine: 2, prefix: "" },
		});
	});

	it("accepts an extra info string after the language identifier", () => {
		expect(
			findTdslFenceAtCursor(["```tdsl extra info", "timeline {}", "```"], 1),
		).toEqual({
			status: "found",
			range: { openLine: 0, closeLine: 2, prefix: "" },
		});
	});

	it("accepts a tab between the language identifier and extra info", () => {
		const lines = ["~~~tdsl\textra", "timeline {}", "~~~"];
		const range = { openLine: 0, closeLine: 2, prefix: "" };
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "found",
			range,
		});
		expect(listTdslFenceRanges(lines)).toEqual([range]);
	});

	it("ignores a language whose name merely starts with tdsl", () => {
		expect(
			findTdslFenceAtCursor(["```tdslx", "timeline {}", "```"], 1),
		).toEqual({ status: "not-in-block" });
		expect(listTdslFenceRanges(["```tdslx", "timeline {}", "```"])).toEqual([]);
	});

	it("does not treat a backtick-containing info string as a tdsl fence", () => {
		// CommonMark forbids backticks in a backtick fence's info string.
		expect(
			findTdslFenceAtCursor(["```tdsl `x`", "timeline {}", "```"], 1),
		).toEqual({ status: "not-in-block" });
	});

	it("finds a tilde fence nested inside a callout", () => {
		expect(
			findTdslFenceAtCursor(
				["> [!note]", "> ~~~tdsl", "> timeline {}", "> ~~~", "after"],
				2,
			),
		).toEqual({
			status: "found",
			range: { openLine: 1, closeLine: 3, prefix: "> " },
		});
	});

	it("treats a nested shorter tdsl fence as body of the outer block", () => {
		// The inner ```tdsl line is body text of the ````tdsl block, so the
		// outer fence pair is the one to format.
		expect(
			findTdslFenceAtCursor(["````tdsl", "```tdsl", "body", "````"], 2),
		).toEqual({
			status: "found",
			range: { openLine: 0, closeLine: 3, prefix: "" },
		});
	});

	it("does not treat a tdsl fence inside another language's block as a block", () => {
		expect(
			findTdslFenceAtCursor(
				["````md", "```tdsl", "timeline {}", "```", "````"],
				2,
			),
		).toEqual({ status: "not-in-block" });
	});

	it("finds a tdsl block that follows another closed block", () => {
		expect(
			findTdslFenceAtCursor(
				["```js", "console.log(1)", "```", "```tdsl", "timeline {}", "```"],
				4,
			),
		).toEqual({
			status: "found",
			range: { openLine: 3, closeLine: 5, prefix: "" },
		});
	});

	it("reports not-in-block when the cursor is inside an unclosed non-tdsl block", () => {
		expect(findTdslFenceAtCursor(["```js", "console.log(1)"], 1)).toEqual({
			status: "not-in-block",
		});
	});
});

describe("closing fence indentation (CommonMark: up to 3 spaces)", () => {
	for (const indent of [1, 2, 3]) {
		it(`closes a top-level block with a close fence indented ${indent} space(s)`, () => {
			const lines = [
				"```tdsl",
				"timeline {}",
				`${" ".repeat(indent)}\`\`\``,
				"",
				"```tdsl",
				"timeline {}",
				"```",
			];
			expect(listTdslFenceRanges(lines)).toEqual([
				{ openLine: 0, closeLine: 2, prefix: "" },
				{ openLine: 4, closeLine: 6, prefix: "" },
			]);
			expect(findTdslFenceAtCursor(lines, 5)).toEqual({
				status: "found",
				range: { openLine: 4, closeLine: 6, prefix: "" },
			});
		});
	}

	for (const [openIndent, closeIndent] of [
		[2, 0],
		[3, 1],
		[3, 0],
	] as const) {
		it(`closes an open fence indented ${openIndent} with a shallower close indented ${closeIndent} (#306)`, () => {
			const lines = [
				`${" ".repeat(openIndent)}~~~tdsl`,
				`${" ".repeat(openIndent)}timeline {}`,
				`${" ".repeat(closeIndent)}~~~`,
				"",
				"~~~tdsl",
				"timeline {}",
				"~~~",
			];
			expect(listTdslFenceRanges(lines)).toEqual([
				{ openLine: 0, closeLine: 2, prefix: " ".repeat(openIndent) },
				{ openLine: 4, closeLine: 6, prefix: "" },
			]);
			expect(findTdslFenceAtCursor(lines, 5)).toEqual({
				status: "found",
				range: { openLine: 4, closeLine: 6, prefix: "" },
			});
		});
	}

	for (const [openIndent, bodyIndent] of [
		[1, 4],
		[3, 6],
		[3, 4],
	] as const) {
		it(`does not close a top-level fence indented ${openIndent} on a body fence indented ${bodyIndent} (#362)`, () => {
			const lines = [
				`${" ".repeat(openIndent)}~~~tdsl`,
				`${" ".repeat(openIndent)}timeline "Title"`,
				`${" ".repeat(bodyIndent)}~~~`,
				`${" ".repeat(openIndent)}continued "x" { unit year; range 1..10; }`,
				"~~~",
			];
			expect(listTdslFenceRanges(lines)).toEqual([
				{ openLine: 0, closeLine: 4, prefix: " ".repeat(openIndent) },
			]);
			expect(findTdslFenceAtCursor(lines, 3)).toEqual({
				status: "found",
				range: { openLine: 0, closeLine: 4, prefix: " ".repeat(openIndent) },
			});
		});
	}

	it("does not treat a 4-space indented fence as a close fence", () => {
		expect(
			listTdslFenceRanges(["```tdsl", "timeline {}", "    ```", "```"]),
		).toEqual([{ openLine: 0, closeLine: 3, prefix: "" }]);
	});
});

describe("unclosed fence inside a blockquote (#304)", () => {
	const lines = [
		"> ~~~js",
		"> example",
		"",
		"~~~tdsl",
		'timeline "Real" { unit year; range 1..10; }',
		"~~~",
	];
	const range = { openLine: 3, closeLine: 5, prefix: "" };

	it("lists a later top-level tdsl block", () => {
		expect(listTdslFenceRanges(lines)).toEqual([range]);
	});

	it("finds a later top-level tdsl block at the cursor", () => {
		expect(findTdslFenceAtCursor(lines, 4)).toEqual({
			status: "found",
			range,
		});
	});

	it("keeps an unclosed quoted tdsl block scoped to its container", () => {
		const quoted = ["> ```tdsl", "> timeline {}", "", "```tdsl", "x", "```"];
		expect(findTdslFenceAtCursor(quoted, 1)).toEqual({
			status: "missing-close",
		});
		expect(findTdslFenceAtCursor(quoted, 4)).toEqual({
			status: "found",
			range: { openLine: 3, closeLine: 5, prefix: "" },
		});
		expect(listTdslFenceRanges(quoted)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});

	it("does not leave a nested quote when the depth is unchanged", () => {
		expect(
			listTdslFenceRanges(["> > ```tdsl", "> > timeline {}", "> > ```"]),
		).toEqual([{ openLine: 0, closeLine: 2, prefix: "> > " }]);
	});
});

describe("unclosed fence inside a list item (#316)", () => {
	const lines = [
		"- item",
		"  ~~~text",
		"  example",
		"",
		"outside list",
		"~~~tdsl",
		"timeline {}",
		"~~~",
	];
	const range = { openLine: 5, closeLine: 7, prefix: "" };

	it("lists a later top-level tdsl block", () => {
		expect(listTdslFenceRanges(lines)).toEqual([range]);
	});

	it("finds a later top-level tdsl block at the cursor", () => {
		expect(findTdslFenceAtCursor(lines, 6)).toEqual({ status: "found", range });
	});

	it("keeps blank lines and deeper-indented lines inside the fence", () => {
		const inside = ["- item", "  ~~~tdsl", "  a", "", "    b", "  ~~~"];
		expect(listTdslFenceRanges(inside)).toEqual([
			{ openLine: 1, closeLine: 5, prefix: "  " },
		]);
	});
});

describe("indented top-level fence without a list (#320)", () => {
	it.each([2, 3])("detects a fence opened with %i spaces", (n) => {
		const lines = [`${" ".repeat(n)}~~~tdsl`, "timeline {}", "~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 0, closeLine: 2, prefix: " ".repeat(n) },
		]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "found",
			range: { openLine: 0, closeLine: 2, prefix: " ".repeat(n) },
		});
	});

	it("detects an indented fence after a plain paragraph", () => {
		const lines = ["paragraph", "", "  ~~~tdsl", "timeline {}", "  ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "  " },
		]);
	});
});

describe("fence opened on the list marker line (#324)", () => {
	it.each([
		["bullet", ["- ~~~tdsl", "  timeline {}", "  ~~~"], "  "],
		["numbered", ["1. ~~~tdsl", "   timeline {}", "   ~~~"], "   "],
		["quoted list", ["> - ```tdsl", ">   timeline {}", ">   ```"], ">   "],
	])("detects a %s item", (_name, lines, prefix) => {
		const range = { openLine: 0, closeLine: 2, prefix };
		expect(listTdslFenceRanges(lines)).toEqual([range]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "found",
			range,
		});
	});

	it("ends an unclosed fence at the item boundary", () => {
		const lines = ["- ```tdsl", "  timeline {}", "next", "```tdsl", "t", "```"];
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "missing-close",
		});
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});

	it("does not treat a marker without a fence as a block", () => {
		expect(listTdslFenceRanges(["- item", "  text"])).toEqual([]);
	});
});

describe("list-marker fence line in the body is not a close fence (#341)", () => {
	it.each([
		["bullet", "- ~~~"],
		["numbered", "1. ~~~"],
	])("keeps a %s body line inside the block", (_name, bodyLine) => {
		const lines = [
			"~~~tdsl",
			'timeline "Title',
			bodyLine,
			'continued" { unit year; range 1..10; }',
			"~~~",
		];
		const range = { openLine: 0, closeLine: 4, prefix: "" };
		expect(listTdslFenceRanges(lines)).toEqual([range]);
		expect(findTdslFenceAtCursor(lines, 3)).toEqual({
			status: "found",
			range,
		});
	});

	it("still closes on a plain fence line (control)", () => {
		const lines = ["~~~tdsl", 'timeline "Title', "plain title text", "~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 0, closeLine: 3, prefix: "" },
		]);
	});
});

describe("marker outside the list item does not close a list fence (#345)", () => {
	it("treats an unindented marker as leaving the item (unclosed)", () => {
		const lines = ["- ~~~tdsl", "  timeline {}", "~~~"];
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "missing-close",
		});
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("does not detect the inside of a top-level code fence as tdsl", () => {
		const lines = [
			"- ~~~text",
			"  example",
			"~~~",
			"~~~tdsl",
			"timeline {}",
			"~~~",
		];
		// Line 2 leaves the item and opens a plain code fence that swallows the rest.
		expect(findTdslFenceAtCursor(lines, 4)).toEqual({
			status: "not-in-block",
		});
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("still closes on an indented marker inside the item (control)", () => {
		const lines = ["- ~~~tdsl", "  timeline {}", "  ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 0, closeLine: 2, prefix: "  " },
		]);
	});
});

describe("unclosed fence in a quoted list item (#368)", () => {
	const lines = [
		"> - ~~~js",
		">   ignored",
		"> outside list",
		"> ~~~tdsl",
		"> timeline {}",
		"> ~~~",
	];

	it("detects the later tdsl block after leaving the quoted item", () => {
		expect(findTdslFenceAtCursor(lines, 4)).toEqual({
			status: "found",
			range: { openLine: 3, closeLine: 5, prefix: "> " },
		});
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "> " },
		]);
	});

	it("still closes on an indented marker inside the quoted item (control)", () => {
		const closed = [
			"> - ~~~js",
			">   ignored",
			">   ~~~",
			"> ~~~tdsl",
			"> timeline {}",
			"> ~~~",
		];
		expect(listTdslFenceRanges(closed)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "> " },
		]);
	});
});

describe("unclosed fence on a quoted list continuation line (#382)", () => {
	const lines = [
		"> - item",
		">   ~~~js",
		">   text",
		"> outside",
		"> ~~~tdsl",
		"> timeline {}",
		"> ~~~",
	];

	it("detects the later tdsl block after leaving the quoted item", () => {
		expect(findTdslFenceAtCursor(lines, 5)).toEqual({
			status: "found",
			range: { openLine: 4, closeLine: 6, prefix: "> " },
		});
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 4, closeLine: 6, prefix: "> " },
		]);
	});

	it("still closes on an indented marker inside the item (control)", () => {
		const closed = [
			"> - item",
			">   ~~~js",
			">   text",
			">   ~~~",
			"> ~~~tdsl",
			"> timeline {}",
			"> ~~~",
		];
		expect(listTdslFenceRanges(closed)).toEqual([
			{ openLine: 4, closeLine: 6, prefix: "> " },
		]);
	});
});

describe("listTdslFenceRanges", () => {
	it("returns an empty list when the document has no fences", () => {
		expect(listTdslFenceRanges(["plain markdown", "more text"])).toEqual([]);
	});

	it("lists a single closed tdsl block", () => {
		expect(
			listTdslFenceRanges(["before", "```tdsl", "timeline {}", "```", "after"]),
		).toEqual([{ openLine: 1, closeLine: 3, prefix: "" }]);
	});

	it("lists every closed tdsl block in the document", () => {
		expect(
			listTdslFenceRanges([
				"```tdsl",
				"timeline {}",
				"```",
				"between",
				"```tdsl",
				"timeline {}",
				"```",
			]),
		).toEqual([
			{ openLine: 0, closeLine: 2, prefix: "" },
			{ openLine: 4, closeLine: 6, prefix: "" },
		]);
	});

	it("ignores non-tdsl code fences", () => {
		expect(listTdslFenceRanges(["```js", "console.log(1)", "```"])).toEqual([]);
	});

	it("omits an unclosed trailing tdsl block instead of erroring", () => {
		expect(
			listTdslFenceRanges(["```tdsl", "timeline {}", "still open"]),
		).toEqual([]);
	});

	it("still lists a closed tdsl block that precedes an unclosed trailing block", () => {
		expect(
			listTdslFenceRanges([
				"```tdsl",
				"timeline {}",
				"```",
				"```tdsl",
				"still open",
			]),
		).toEqual([{ openLine: 0, closeLine: 2, prefix: "" }]);
	});

	it("lists a tdsl block nested inside a callout", () => {
		expect(
			listTdslFenceRanges([
				"> [!note]",
				"> ```tdsl",
				"> timeline {}",
				"> ```",
				"after",
			]),
		).toEqual([{ openLine: 1, closeLine: 3, prefix: "> " }]);
	});

	it("does not treat a tdsl fence inside another language's block as a block", () => {
		expect(
			listTdslFenceRanges(["````md", "```tdsl", "timeline {}", "```", "````"]),
		).toEqual([]);
	});

	it("lists a tilde fence (~~~tdsl)", () => {
		expect(
			listTdslFenceRanges(["~~~tdsl", "timeline {}", "~~~", "after"]),
		).toEqual([{ openLine: 0, closeLine: 2, prefix: "" }]);
	});

	it("accepts a longer close fence than the open fence", () => {
		expect(listTdslFenceRanges(["````tdsl", "timeline {}", "`````"])).toEqual([
			{ openLine: 0, closeLine: 2, prefix: "" },
		]);
	});
});

describe("indented code block is not a fence (#338)", () => {
	it("ignores a 4-space indented fence outside a list", () => {
		const lines = ["    ~~~tdsl", "    timeline {}", "    ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "not-in-block",
		});
	});

	it("ignores a tab indented fence outside a list", () => {
		const lines = ["\t```tdsl", "\ttimeline {}", "\t```"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("keeps a deeply indented fence inside a list item", () => {
		const lines = ["- item", "    ~~~tdsl", "    timeline {}", "    ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: "    " },
		]);
	});
});

describe("indented code block inside a list item is not a fence (#519)", () => {
	it("ignores a fence indented 4+ columns beyond the item content", () => {
		const lines = [
			"- item",
			"",
			"      ~~~tdsl",
			"      timeline {}",
			"      ~~~",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 3)).toEqual({
			status: "not-in-block",
		});
	});

	it("still detects a fence indented under the item content", () => {
		const lines = ["- item", "", "    ~~~tdsl", "    timeline {}", "    ~~~"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("treats a bare marker item's content column as marker width + 1", () => {
		const ok = ["-", "", "    ~~~tdsl", "    timeline {}", "    ~~~"];
		expect(listTdslFenceRanges(ok)).toHaveLength(1);
		const code = ["-", "", "      ~~~tdsl", "      timeline {}", "      ~~~"];
		expect(listTdslFenceRanges(code)).toEqual([]);
	});

	it("does not hide a fence after an <!-- in list indented code", () => {
		const lines = [
			"- item",
			"",
			"      <!-- literal",
			"",
			"    ~~~tdsl",
			"    timeline {}",
			"    ~~~",
		];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("counts from the content column of an ordered item", () => {
		const lines = [
			"1. item",
			"",
			"       ~~~tdsl",
			"       timeline {}",
			"       ~~~",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		const ok = [
			"1. item",
			"",
			"      ~~~tdsl",
			"      timeline {}",
			"      ~~~",
		];
		expect(listTdslFenceRanges(ok)).toHaveLength(1);
	});
});

describe("indented code starting on a list marker line is not a fence (#596)", () => {
	it.each(["-", "1.", "- -", "> -"])(
		"ignores a fence 5 spaces after %s",
		(marker) => {
			const quote = marker.startsWith(">") ? "> " : "";
			const column = marker.length - quote.length + 5;
			const body = `${quote}${" ".repeat(column)}`;
			const lines = [
				`${marker}     ~~~tdsl`,
				`${body}timeline {}`,
				`${body}~~~`,
			];
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 1)).toEqual({
				status: "not-in-block",
			});
		},
	);

	it("ignores it in a quoted list nested in a list item", () => {
		const code = [
			"- > -     ~~~tdsl",
			"  >       timeline {}",
			"  >       ~~~",
		];
		expect(listTdslFenceRanges(code)).toEqual([]);
		expect(findTdslFenceAtCursor(code, 1)).toEqual({ status: "not-in-block" });
		const fenced = ["- > - ~~~tdsl", "  >   timeline {}", "  >   ~~~"];
		expect(listTdslFenceRanges(fenced)).toHaveLength(1);
	});

	it("still detects a fence 1 space after the marker", () => {
		const lines = ["- ~~~tdsl", "  timeline {}", "  ~~~"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, 1).status).toBe("found");
	});

	it("still detects a later fence at the item's content column", () => {
		const lines = ["-     code", "", "  ~~~tdsl", "  timeline {}", "  ~~~"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	// The gap after the marker is measured in columns, not characters (#712).
	it.each([
		["-\t  ", "      "],
		["-     ", "      "],
		["- -\t    ", "        "],
		["> -\t    ", ">       "],
		["- > -\t  ", "  >       "],
	])("ignores a fence 5 columns after %j", (head, body) => {
		const lines = [`${head}~~~tdsl`, `${body}timeline {}`, `${body}~~~`];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({ status: "not-in-block" });
	});

	it.each(["-\t ", "-    "])("detects a fence 4 columns after %j", (head) => {
		const lines = [`${head}~~~tdsl`, "     timeline {}", "     ~~~"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, 1).status).toBe("found");
	});
});

describe("indented code block inside a blockquote is not a fence (#489)", () => {
	it("ignores a quoted fence indented 4+ columns after the quote marker", () => {
		const lines = [
			">     ~~~tdsl",
			'>     timeline "Demo" {unit year;range 0..100;}',
			">     ~~~",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "not-in-block",
		});
	});

	it("keeps a deeply indented fence inside a quoted list item", () => {
		const lines = [
			"> - item",
			">     ~~~tdsl",
			">     timeline {}",
			">     ~~~",
		];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: ">     " },
		]);
	});

	it("keeps an ordinary quoted fence", () => {
		const lines = ["> ~~~tdsl", "> timeline {}", "> ~~~"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});
});

describe("quote marker indented as code is not a blockquote (#704)", () => {
	const fenceAt = (indent: string) => [
		`${indent}> ~~~tdsl`,
		`${indent}> timeline {}`,
		`${indent}> ~~~`,
	];

	it.each(["    ", "\t"])("ignores a quoted fence after %j", (indent) => {
		const lines = fenceAt(indent);
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "not-in-block",
		});
	});

	it("keeps a quoted fence indented 3 spaces", () => {
		const lines = fenceAt("   ");
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, 1).status).toBe("found");
	});

	it("keeps a quoted fence indented 4 spaces inside a list item", () => {
		const lines = ["- item", "", ...fenceAt("    ")];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it.each(["  > paragraph", "  paragraph"])(
		"finds the list item past the continuation line %j",
		(continuation) => {
			const lines = ["- item", continuation, ...fenceAt("    ")];
			expect(listTdslFenceRanges(lines)).toHaveLength(1);
		},
	);

	it("ignores a quoted fence once a paragraph has left the list", () => {
		const lines = ["- item", "", "paragraph", "", ...fenceAt("    ")];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});
});

describe("quoted list: fence indent vs item content column (#539)", () => {
	it("A: detects a fence indented past the item whose body returns to the item column", () => {
		const lines = ["> - item", ">     ~~~tdsl", ">   timeline {}", ">   ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: ">     " },
		]);
		expect(findTdslFenceAtCursor(lines, 2).status).toBe("found");
	});

	it("B: treats a fence 4+ columns past the item content as indented code", () => {
		const lines = [
			"> - item",
			">",
			">       ~~~tdsl",
			">       timeline {}",
			">       ~~~",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 3)).toEqual({
			status: "not-in-block",
		});
	});

	it("control: 5 spaces after the marker is still a tdsl fence", () => {
		const lines = [
			"> - item",
			">",
			">     ~~~tdsl",
			">     timeline {}",
			">     ~~~",
		];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});
});

describe("tab and space indentation are compared by columns (#347)", () => {
	const tabbed = ["-\t~~~tdsl", "\ttimeline {};", "\t~~~"];
	const mixed = ["- item", "    ~~~tdsl", "\ttimeline {};", "\t~~~"];

	it("finds a list fence continued with a tab like one continued with spaces", () => {
		expect(findTdslFenceAtCursor(tabbed, 1)).toEqual({
			status: "found",
			range: { openLine: 0, closeLine: 2, prefix: "    " },
		});
	});

	it("finds a fence whose open and body lines mix spaces and a tab", () => {
		const r = findTdslFenceAtCursor(mixed, 2);
		expect(r.status).toBe("found");
	});

	it("lists tab-indented list fences", () => {
		expect(listTdslFenceRanges(tabbed)).toHaveLength(1);
		expect(listTdslFenceRanges(mixed)).toHaveLength(1);
	});
});

describe("fence inside an HTML comment is not a code block (#434)", () => {
	const commented = [
		"<!--",
		"```tdsl",
		'timeline "Hidden" { unit year; range 0..10; }',
		"```",
		"-->",
	];

	it("does not detect a commented-out fence at the cursor", () => {
		expect(findTdslFenceAtCursor(commented, 2)).toEqual({
			status: "not-in-block",
		});
		expect(listTdslFenceRanges(commented)).toEqual([]);
	});

	it("handles a single-line comment and a comment closing mid-line", () => {
		expect(
			listTdslFenceRanges(["<!-- note -->", "```tdsl", "x", "```"]),
		).toEqual([{ openLine: 1, closeLine: 3, prefix: "" }]);
		expect(
			listTdslFenceRanges(["<!-- a", "```tdsl", "```", "--> text"]),
		).toEqual([]);
	});

	it("detects a normal fence after the comment closes", () => {
		const lines = [...commented, "", "```tdsl", "timeline {};", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 6, closeLine: 8, prefix: "" },
		]);
		expect(findTdslFenceAtCursor(lines, 7).status).toBe("found");
	});

	it("keeps a comment marker inside a code fence body literal", () => {
		const lines = ["```js", "<!--", "```", "```tdsl", "timeline {};", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});

	it("ignores a comment marker inside an inline code span", () => {
		const lines = ["use `<!--` to comment", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});
});

describe("fence inside a raw HTML block (pre / script) is not a code block (#441)", () => {
	for (const tag of ["pre", "script"]) {
		const hidden = [
			`<${tag}>`,
			"~~~tdsl",
			'timeline "Hidden" { unit year; range 0..10; }',
			"~~~",
			`</${tag}>`,
		];

		it(`does not detect a fence inside <${tag}>`, () => {
			expect(listTdslFenceRanges(hidden)).toEqual([]);
			expect(findTdslFenceAtCursor(hidden, 2)).toEqual({
				status: "not-in-block",
			});
		});

		it(`detects a normal fence after </${tag}>`, () => {
			const lines = [...hidden, "", "```tdsl", "timeline {};", "```"];
			expect(listTdslFenceRanges(lines)).toEqual([
				{ openLine: 6, closeLine: 8, prefix: "" },
			]);
		});
	}

	it("handles a block closed on its opening line", () => {
		expect(
			listTdslFenceRanges(["<pre>x</pre>", "```tdsl", "x", "```"]),
		).toHaveLength(1);
	});

	it("does not treat HTML text inside a code fence body as a block", () => {
		const lines = ["```js", "<pre>", "```", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});

	it("does not match tags that merely start with pre", () => {
		expect(
			listTdslFenceRanges(["<preview>x", "```tdsl", "x", "```"]),
		).toHaveLength(1);
	});
});

describe("fence inside a quoted raw HTML block is not a code block (#453)", () => {
	for (const tag of ["pre", "script"]) {
		const hidden = [
			`> <${tag}>`,
			"> ~~~tdsl",
			'> timeline "Hidden" { unit year; range 0..10; }',
			"> ~~~",
			`> </${tag}>`,
		];

		it(`does not detect a fence inside a quoted <${tag}>`, () => {
			expect(listTdslFenceRanges(hidden)).toEqual([]);
			expect(findTdslFenceAtCursor(hidden, 2)).toEqual({
				status: "not-in-block",
			});
		});

		it(`detects a quoted fence after </${tag}>`, () => {
			const lines = [...hidden, ">", "> ```tdsl", "> timeline {};", "> ```"];
			expect(listTdslFenceRanges(lines)).toEqual([
				{ openLine: 6, closeLine: 8, prefix: "> " },
			]);
		});
	}

	it("ends the quoted HTML block when the blockquote ends", () => {
		const lines = ["> <pre>", "", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
	});
});

describe("fence inside a block-level HTML block (type 6) is not a code block (#466)", () => {
	const hidden = ["<div>", "~~~tdsl", "timeline {}", "~~~", "</div>"];

	it("does not detect a fence directly inside a div", () => {
		expect(listTdslFenceRanges(hidden)).toEqual([]);
		expect(findTdslFenceAtCursor(hidden, 2)).toEqual({
			status: "not-in-block",
		});
	});

	it("detects a real fence after the blank line that ends the HTML block", () => {
		const lines = [...hidden, "", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 6, closeLine: 8, prefix: "" },
		]);
	});

	it.each(["\u00a0", "x"])(
		"does not end the HTML block at a %j line (#705)",
		(body) => {
			const lines = ["<div>", body, "~~~tdsl", "timeline {}", "~~~", "</div>"];
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 3)).toEqual({
				status: "not-in-block",
			});
		},
	);

	it.each([
		["<div>", ">", "~~~tdsl", "timeline {}", "~~~", "</div>"],
		["> <div>", "> >", "> ~~~tdsl", "> timeline {}", "> ~~~", "> </div>"],
		["- <div>", "  >", "  ~~~tdsl", "  timeline {}", "  ~~~", "  </div>"],
	])(
		"does not end the HTML block %j at a %j line (#783)",
		(...lines: string[]) => {
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 3)).toEqual({
				status: "not-in-block",
			});
		},
	);

	it("ends a quoted HTML block at an empty quoted line (#783)", () => {
		const lines = [
			"> <div>",
			">",
			"> ~~~tdsl",
			"> timeline {}",
			"> ~~~",
			"> </div>",
		];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, 3)).toMatchObject({ status: "found" });
	});

	it("ends the HTML block at an empty line (#705)", () => {
		const lines = ["<div>", "", "~~~tdsl", "timeline {}", "~~~", "</div>"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, 3)).toMatchObject({ status: "found" });
	});

	it("keeps a fence preceded by a blank line inside a div", () => {
		const lines = ["<div>", "", "```tdsl", "x", "```", "</div>"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
	});

	it("does not treat HTML text inside code or unknown tags as a block", () => {
		expect(
			listTdslFenceRanges(["<divx a=1 b>x", "```tdsl", "x", "```"]),
		).toHaveLength(1);
		expect(
			listTdslFenceRanges(["```js", "<div>", "```", "```tdsl", "x", "```"]),
		).toEqual([{ openLine: 3, closeLine: 5, prefix: "" }]);
	});
});

describe("fence inside a lone-tag HTML block (type 7) is not a code block (#493)", () => {
	for (const tag of ["span", "custom-widget", "divx", "a href='x'", "br/"]) {
		const name = tag.split(/[\s/]/)[0];
		const hidden = [
			"",
			`<${tag}>`,
			"~~~tdsl",
			"timeline {}",
			"~~~",
			`</${name}>`,
		];

		it(`does not detect a fence inside <${tag}>`, () => {
			expect(listTdslFenceRanges(hidden)).toEqual([]);
			expect(findTdslFenceAtCursor(hidden, 3)).toEqual({
				status: "not-in-block",
			});
		});
	}

	it("detects a real fence after the blank line that ends the block", () => {
		const lines = ["<span>", "x", "", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});

	it("keeps a fence preceded by a blank line inside the tag", () => {
		const lines = ["<span>", "", "```tdsl", "x", "```", "</span>"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
	});

	it("cannot interrupt a paragraph", () => {
		const lines = ["text", "<span>", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
	});

	it("does not treat a tag followed by text or a raw tag as type 7", () => {
		expect(
			listTdslFenceRanges(["<span>x</span>", "```tdsl", "x", "```"]),
		).toHaveLength(1);
	});
});

describe("lone-tag HTML block directly after an ATX heading (#583)", () => {
	const body = ["<span>", "~~~tdsl", "timeline {}", "~~~", "</span>"];

	for (const heading of ["# Heading", "###### Heading", "#", "> # Heading"]) {
		const quote = heading.startsWith(">") ? "> " : "";
		const lines = [heading, ...body.map((line) => quote + line)];

		it(`does not detect a fence after ${JSON.stringify(heading)}`, () => {
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 3)).toEqual({
				status: "not-in-block",
			});
		});
	}

	it("keeps the fence when a lone tag follows paragraph text", () => {
		expect(listTdslFenceRanges(["Heading", ...body])).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
	});

	it("treats a # without a following space as paragraph text", () => {
		expect(listTdslFenceRanges(["#Heading", ...body])).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
	});
});

describe("lone-tag HTML block after a thematic break or setext heading (#597)", () => {
	const body = ["<span>", "~~~tdsl", "timeline {}", "~~~", "</span>"];
	const tail = ["", "~~~tdsl", "timeline {}", "~~~"];

	it.each([
		[["Heading", "==="]],
		[["Heading", "---"]],
		[["Heading", "-"]],
		[["Paragraph", "", "***"]],
		[["Paragraph", "***"]],
		[["Paragraph", "_ _ _"]],
		[["> Heading", "> ==="]],
		[["- Heading", "  ==="]],
		[["- item", "- - -"]],
	])("detects only the later fence after %j", (head) => {
		const quote = head[0]?.startsWith(">") ? "> " : "";
		const html = body.map((line) => quote + line);
		const openLine = head.length + html.length + 1;
		expect(listTdslFenceRanges([...head, ...html, ...tail])).toEqual([
			{ openLine, closeLine: openLine + 2, prefix: "" },
		]);
	});

	it.each([
		[["==="]],
		[["Paragraph", "", "==="]],
		[["> Paragraph", "==="]],
		[["- item", "==="]],
	])("keeps the paragraph open after %j", (head) => {
		expect(listTdslFenceRanges([...head, ...body])).toEqual([
			{ openLine: head.length + 1, closeLine: head.length + 3, prefix: "" },
		]);
	});
});

describe("fence inside a processing instruction / CDATA is not a code block (#468)", () => {
	const body = ["~~~tdsl", "timeline {}", "~~~"];
	const cases: [string, string, string][] = [
		["processing instruction", "<?example", "?>"],
		["CDATA", "<![CDATA[", "]]>"],
		["HTML declaration (#495)", "<!DOCTYPE html [", "]>"],
	];

	for (const [name, open, close] of cases) {
		const hidden = [open, ...body, close];

		it(`does not detect a fence inside a ${name}`, () => {
			expect(listTdslFenceRanges(hidden)).toEqual([]);
			expect(findTdslFenceAtCursor(hidden, 2)).toEqual({
				status: "not-in-block",
			});
		});

		it(`detects a real fence after the ${name} ends`, () => {
			const lines = [...hidden, "", "```tdsl", "x", "```"];
			expect(listTdslFenceRanges(lines)).toEqual([
				{ openLine: 6, closeLine: 8, prefix: "" },
			]);
		});

		it(`ends a single-line ${name} on its own line`, () => {
			const lines = [`${open} ${close}`, "```tdsl", "x", "```"];
			expect(listTdslFenceRanges(lines)).toEqual([
				{ openLine: 1, closeLine: 3, prefix: "" },
			]);
		});
	}

	it("keeps the same symbols inside a normal fence body as DSL text", () => {
		const lines = ["```tdsl", "<?x", "<![CDATA[", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 0, closeLine: 3, prefix: "" },
		]);
	});
});

describe("fence inside a raw HTML block in a list item is not a code block (#498)", () => {
	const real = ["```tdsl", "x", "```"];

	it("hides a fence inside `- <pre>`", () => {
		const lines = [
			"- <pre>",
			"  ~~~tdsl",
			"  timeline {}",
			"  ~~~",
			"  </pre>",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({ status: "not-in-block" });
	});

	it("hides a fence inside an indented <pre> under a numbered item", () => {
		const lines = [
			"1. item",
			"",
			"    <pre>",
			"    ~~~tdsl",
			"    timeline {}",
			"    ~~~",
			"    </pre>",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("detects a real fence after the list ends", () => {
		const lines = [
			"- <pre>",
			"  ~~~tdsl",
			"  x",
			"  ~~~",
			"  </pre>",
			"",
			...real,
		];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 6, closeLine: 8, prefix: "" },
		]);
	});

	it("ends an unclosed list <pre> where the item ends", () => {
		const lines = ["- <pre>", "  text", "", ...real];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});

	it("still detects an ordinary fence in a list item", () => {
		const lines = ["- ~~~tdsl", "  x", "  ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 0, closeLine: 2, prefix: "  " },
		]);
	});
});

describe("HTML block in a quoted list or a list div/span hides fences (#500)", () => {
	it("hides a fence inside `> - <pre>`", () => {
		const lines = [
			"> - <pre>",
			">   ~~~tdsl",
			">   timeline {}",
			">   ~~~",
			">   </pre>",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({ status: "not-in-block" });
	});

	it.each(["div", "span"])(
		"hides a fence inside an indented <%s> under a numbered item",
		(tag) => {
			const lines = [
				"1. item",
				"",
				`    <${tag}>`,
				"    ~~~tdsl",
				"    timeline {}",
				"    ~~~",
				`    </${tag}>`,
			];
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 4)).toEqual({
				status: "not-in-block",
			});
		},
	);

	it("still detects a real fence in a quoted list", () => {
		const lines = ["> - ~~~tdsl", ">   x", ">   ~~~"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("detects a real fence after the quoted list HTML ends", () => {
		const lines = ["> - <pre>", ">   </pre>", "", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});
});

describe("HTML block opened behind nested list markers (#675)", () => {
	it.each(["pre", "div"])("hides a fence inside `- - <%s>`", (tag) => {
		const lines = [
			`- - <${tag}>`,
			"    ~~~tdsl",
			"    text",
			"    ~~~",
			`    </${tag}>`,
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({ status: "not-in-block" });
	});

	it("detects a real fence after the nested list ends", () => {
		const lines = ["- - <pre>", "    text", "", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});

	// 5+ spaces after a nested marker start indented code, not an HTML block.
	it("does not open raw HTML from code after a nested marker", () => {
		const lines = ["- -     <pre>", "", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("keeps a thematic break inside a list item as a block boundary", () => {
		const lines = ["- * * *", "<span>", "```tdsl", "x", "```"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});
});

describe("5+ spaces after a list marker win over an HTML block start (#677)", () => {
	it.each([
		["-     <pre>", "      next"],
		["-     <div>", "      next"],
		["> -     <pre>", ">       next"],
	])("treats `%s` and the next line as indented code", (first, second) => {
		const lines = [first, second];
		expect(isInsideCodeBlock(lines, 0, first.length - 1)).toBe(true);
		expect(isInsideCodeBlock(lines, 1, second.length - 2)).toBe(true);
	});

	it("still opens raw HTML for `- <pre>`", () => {
		const lines = ["- <pre>", "  next"];
		expect(isInsideCodeBlock(lines, 0, 6)).toBe(false);
		expect(isInsideCodeBlock(lines, 1, 5)).toBe(false);
		expect(
			listTdslFenceRanges(["- <pre>", "  ```tdsl", "  x", "  ```"]),
		).toEqual([]);
	});
});

describe("HTML opened on a list continuation line ends with the item (#681)", () => {
	const openers = ["<pre>", "<div>", "<!--"];

	it.each(openers)("detects a top-level fence after `  %s`", (opener) => {
		const lines = ["- item", `  ${opener}`, "~~~tdsl", "body", "~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it.each(openers)(
		"hides a fence inside the same item after `%s`",
		(opener) => {
			const lines = ["- item", `  ${opener}`, "  ~~~tdsl", "  body", "  ~~~"];
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 3)).toEqual({
				status: "not-in-block",
			});
		},
	);

	it.each([
		["code block", ["```text", "- item", "  ```"]],
		["raw HTML block", ["<pre>", "- item", "  </pre>"]],
		["HTML block", ["<div>", "- item", ""]],
	])("ignores a list marker inside a %s", (_name, before) => {
		const lines = [...before, "  <pre>", "~~~tdsl", "body", "~~~", "</pre>"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("keeps a block short of the content column outside the item", () => {
		const lines = ["1. item", "  <pre>", "~~~tdsl", "body", "~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});
});

describe("unclosed backtick does not disable comment detection (#510)", () => {
	const commented = ["<!--", "```tdsl", "timeline {}", "```", "-->"];

	it("ignores a fence inside a comment after an unclosed backtick", () => {
		expect(listTdslFenceRanges(["text `", ...commented])).toEqual([]);
		expect(findTdslFenceAtCursor(["text `", ...commented], 3).status).toBe(
			"not-in-block",
		);
	});

	it("does not take a backtick in the fence body as a span closer", () => {
		const lines = [
			"text `",
			"<!--",
			"```tdsl",
			'timeline "`" {}',
			"```",
			"-->",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("not-in-block");
	});

	it("matches the control without a backtick", () => {
		expect(listTdslFenceRanges(["text", ...commented])).toEqual([]);
		expect(listTdslFenceRanges(["text `closed`", ...commented])).toEqual([]);
	});

	it("still ignores a comment opener inside a multi-line code span", () => {
		const lines = [
			"text `",
			"<!--",
			"` after",
			"```tdsl",
			"timeline {}",
			"```",
		];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});
});

describe("comment opener in code / escape context does not hide later fences (#442)", () => {
	const fence = [
		"~~~tdsl",
		'timeline "Hidden" { unit year; range 0..10; }',
		"~~~",
	];

	it("ignores <!-- in an indented code block", () => {
		const lines = ["    <!--", "", ...fence];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it("ignores <!-- in an indented code block inside a blockquote (#502)", () => {
		const lines = ["> " + "    <!--", "", ...fence];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
	});

	it("still treats a quoted <!-- in a paragraph as a comment (#502)", () => {
		const lines = [
			"> text",
			">     <!--",
			...fence.map((l) => `> ${l}`),
			"> -->",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("still treats a quoted <!-- inside a quoted list item as a comment (#502)", () => {
		const lines = [
			"> - item",
			">",
			">     <!--",
			...fence.map((l) => `>   ${l}`),
			">   -->",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("an unclosed quoted <!-- does not hide a fence after the quote (#504)", () => {
		const lines = ["> <!--", "", ...fence];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it("an unclosed quoted <!-- ends at a non-quoted line without a blank (#504)", () => {
		const lines = ["> <!--", ...fence];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: "" },
		]);
	});

	it("a quoted <!-- still hides a fence in the same quote (#504)", () => {
		const lines = ["> <!--", ">", ...fence.map((l) => `> ${l}`)];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("an unclosed <!-- in a list item does not hide a fence after the list (#506)", () => {
		const lines = ["- <!--", "", ...fence];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it("an unclosed <!-- in a quoted list item does not hide a fence after it (#506)", () => {
		const outside = ["> - <!--", "", ...fence];
		expect(listTdslFenceRanges(outside)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "" },
		]);
		const sameQuote = ["> - <!--", ">", ...fence.map((l) => `> ${l}`)];
		expect(listTdslFenceRanges(sameQuote)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "> " },
		]);
		const inItem = ["> - <!--", ">", ...fence.map((l) => `>   ${l}`)];
		expect(listTdslFenceRanges(inItem)).toEqual([]);
	});

	it("a <!-- in a list item still hides a fence in the same item (#506)", () => {
		const lines = ["- <!--", "", ...fence.map((l) => `  ${l}`), "  -->"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("ignores an escaped <!--", () => {
		const lines = ["\\<!--", "", ...fence];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("ignores <!-- inside a multi-line inline code span", () => {
		const lines = ["text `code", "<!-- more` end", "", ...fence];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("still hides a fence inside a real comment after a closed code span", () => {
		const lines = ["`x` <!--", ...fence, "-->"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("still treats an indented <!-- continuing a paragraph as a comment", () => {
		const lines = ["para", "    <!--", ...fence, "-->"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("an unclosed code span does not leak past a blank line", () => {
		const lines = ["a ` b", "", "<!-- c -->", ...fence];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});
});

describe("fence inside YAML frontmatter is not a code block (#472)", () => {
	const fence = ["```tdsl", 'timeline "T" { unit year; range 1..10; }', "```"];
	const meta = ["---", "example: |", ...fence.map((l) => `  ${l}`), "---"];

	it("ignores a tdsl fence in frontmatter and finds the body one", () => {
		const lines = [...meta, "", ...fence];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 7, closeLine: 9, prefix: "" },
		]);
		expect(findTdslFenceAtCursor(lines, 3)).toEqual({
			status: "not-in-block",
		});
	});

	it("treats `...` as a frontmatter closer", () => {
		const lines = [...meta.slice(0, -1), "...", ...fence];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("does not treat an unclosed leading --- as frontmatter", () => {
		const lines = ["---", ...fence];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("only a first-line --- opens frontmatter", () => {
		const lines = ["", ...meta];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});
});

describe("quote opened on a list item line (#520)", () => {
	const lines = ["- > ~~~tdsl", "  > timeline {}", "  > ~~~"];
	const range = { openLine: 0, closeLine: 2, prefix: "  > " };

	it("lists and locates the fence", () => {
		expect(listTdslFenceRanges(lines)).toEqual([range]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "found",
			range,
		});
	});

	it("supports ordered markers and backtick fences", () => {
		expect(
			listTdslFenceRanges(["1. > ```tdsl", "   > timeline {}", "   > ```"]),
		).toEqual([{ openLine: 0, closeLine: 2, prefix: "   > " }]);
	});

	it("ends the fence where the quote ends", () => {
		expect(
			findTdslFenceAtCursor(["- > ~~~tdsl", "  > timeline {}", "text"], 1),
		).toEqual({ status: "missing-close" });
	});

	it("ignores other languages", () => {
		expect(listTdslFenceRanges(["- > ~~~js", "  > x", "  > ~~~"])).toEqual([]);
	});
});

describe("inner quote on a list line inside an outer quote (#656)", () => {
	const lines = ["> - > ~~~tdsl", ">   > timeline {}", ">   > ~~~"];
	const range = { openLine: 0, closeLine: 2, prefix: ">   > " };

	it("lists and locates the fence", () => {
		expect(listTdslFenceRanges(lines)).toEqual([range]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "found",
			range,
		});
	});

	it("ends the fence on a line short of the item's content column", () => {
		expect(
			findTdslFenceAtCursor(
				["> - > ~~~tdsl", ">   > timeline {}", "> > outside"],
				1,
			),
		).toEqual({ status: "missing-close" });
	});

	it("keeps body lines that start with a quote marker inside a quoted item", () => {
		expect(
			listTdslFenceRanges(["> - ~~~tdsl", ">   > text", ">   ~~~"]),
		).toEqual([{ openLine: 0, closeLine: 2, prefix: ">   " }]);
	});
});

describe("list inside a quote opened on a list item line (#531)", () => {
	const same = ["- > - ~~~tdsl", "  >   timeline {}", "  >   ~~~"];
	const split = [
		"- > - item",
		"  >   ~~~tdsl",
		"  >   timeline {}",
		"  >   ~~~",
	];

	it("detects the fence and returns the continuation prefix", () => {
		const range = { openLine: 0, closeLine: 2, prefix: "  >   " };
		expect(listTdslFenceRanges(same)).toEqual([range]);
		expect(findTdslFenceAtCursor(same, 1)).toEqual({ status: "found", range });
	});

	it("matches the split-line form", () => {
		expect(listTdslFenceRanges(split)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: "  >   " },
		]);
		expect(findTdslFenceAtCursor(split, 2).status).toBe("found");
	});

	it("supports ordered markers", () => {
		expect(
			listTdslFenceRanges([
				"1. > 1. ```tdsl",
				"   >    timeline {}",
				"   >    ```",
			]),
		).toEqual([{ openLine: 0, closeLine: 2, prefix: "   >    " }]);
	});
});

describe("nested list markers on the open line (#523)", () => {
	const same = ["- - ~~~tdsl", "    timeline {}", "    ~~~"];
	const split = ["- outer", "  - ~~~tdsl", "    timeline {}", "    ~~~"];

	it("detects a fence opened after two markers on one line", () => {
		const range = { openLine: 0, closeLine: 2, prefix: "    " };
		expect(listTdslFenceRanges(same)).toEqual([range]);
		expect(findTdslFenceAtCursor(same, 1)).toEqual({ status: "found", range });
	});

	it("matches the split-line form", () => {
		expect(listTdslFenceRanges(split)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: "    " },
		]);
		expect(findTdslFenceAtCursor(split, 2).status).toBe("found");
	});

	it("supports mixed ordered markers", () => {
		expect(
			listTdslFenceRanges(["1. - ```tdsl", "     timeline {}", "     ```"]),
		).toEqual([{ openLine: 0, closeLine: 2, prefix: "     " }]);
	});

	it("leaves a quoted nested item at its full continuation width", () => {
		const lines = [
			"> - - ~~~js",
			">     ignored",
			">   outside",
			">   ~~~tdsl",
			">   timeline {}",
			">   ~~~",
		];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});

	it("ends the fence where the item ends", () => {
		expect(
			findTdslFenceAtCursor(["- - ~~~tdsl", "    timeline {}", "text"], 1),
		).toEqual({ status: "missing-close" });
	});
});

describe("fence inside an Obsidian %% comment is not a code block (#526)", () => {
	it("コメント内のフェンスを検出しない", () => {
		const lines = ["%%", "~~~tdsl", "body", "~~~", "%%"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 2).status).toBe("not-in-block");
	});

	it("コメント内の未閉じフェンスがコメント後のブロックを妨げない", () => {
		const lines = ["%%", "~~~js", "%%", "", "~~~tdsl", "timeline {}", "~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 4, closeLine: 6, prefix: "" },
		]);
		expect(findTdslFenceAtCursor(lines, 5).status).toBe("found");
	});

	it("コードブロック本文中の %% は後続の探索を妨げない", () => {
		const lines = ["```js", "%%", "```", "", "~~~tdsl", "timeline {}", "~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 4, closeLine: 6, prefix: "" },
		]);
	});

	it("同一行で閉じる %% コメントは後続に影響しない", () => {
		const lines = ["%% note %%", "~~~tdsl", "timeline {}", "~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: "" },
		]);
	});
});

describe("HTML comment opener inside an Obsidian %% comment is literal (#676)", () => {
	const fence = ["", "~~~tdsl", "timeline {}", "~~~"];

	it.each([
		["同一行", ["%% <!-- %%"]],
		["複数行", ["%% <!--", "%%"]],
		["%% 内の後続行", ["%%", "<!--", "%%"]],
	])("%sでも後続のブロックを検出する", (_, head) => {
		const lines = [...head, ...fence];
		const openLine = head.length + 1;
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine, closeLine: openLine + 2, prefix: "" },
		]);
		expect(findTdslFenceAtCursor(lines, openLine + 1).status).toBe("found");
	});

	it.each([
		["単独の HTML コメント", ["<!-- %%"]],
		["%% を閉じた後の HTML コメント", ["%% note %% <!--"]],
		["複数行の %% を閉じた後の HTML コメント", ["%%", "%% <!--"]],
	])("%sの中のフェンスは除外する", (_, head) => {
		const lines = [...head, ...fence, "-->"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});
});

describe("inline code containing %% is not a comment opener (#529)", () => {
	const fence = ["", "~~~tdsl", "timeline {}", "~~~"];
	const expected = [{ openLine: 2, closeLine: 4, prefix: "" }];

	it("二重バッククォートのコードスパン内の %% を無視する", () => {
		const lines = ["example ``%%``", ...fence];
		expect(listTdslFenceRanges(lines)).toEqual(expected);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it("対照: 単一バッククォートでも検出する", () => {
		expect(listTdslFenceRanges(["example `%%`", ...fence])).toEqual(expected);
	});

	it("コードスパン内に ` を含む %% を無視する", () => {
		expect(listTdslFenceRanges(["example ``a`b%%``", ...fence])).toEqual(
			expected,
		);
	});

	it("改行をまたぐコードスパンの後半にある %% を無視する", () => {
		const lines = ["example `code", "more %% end` text", ...fence];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 3, closeLine: 5, prefix: "" },
		]);
	});

	it("コードスパン外の %% は従来どおりコメントを開く", () => {
		expect(listTdslFenceRanges(["``x`` %%", ...fence])).toEqual([]);
	});
});

describe("open fence indented past the list item's content column (#525)", () => {
	const lines = ["- item", "    ~~~tdsl", "  body", "  ~~~"];

	it("lists the block when body and close sit at the content column", () => {
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: "    " },
		]);
	});

	it("finds the block from a body line", () => {
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({
			status: "found",
			range: { openLine: 1, closeLine: 3, prefix: "    " },
		});
	});

	it("does not close a nested item's fence from outside the inner item", () => {
		expect(
			findTdslFenceAtCursor(
				["- - item", "      ~~~tdsl", "    body", "  ~~~"],
				2,
			),
		).toEqual({ status: "missing-close" });
	});

	it("still ends the block at a line outside the item", () => {
		expect(
			findTdslFenceAtCursor(["- item", "    ~~~tdsl", "  body", "text"], 2),
		).toEqual({ status: "missing-close" });
	});
});

describe("body marker 4+ columns past the container content column (#588)", () => {
	const body = [
		"    ~~~tdsl",
		'    timeline "First',
		"     ~~~",
		'    Second" { unit year; range 0..100; }',
		'    lane "Main" as main {}',
		'    span main 10..50 "X" {};',
		" ~~~",
	];

	it.each([
		["quote", body.map((l) => `>${l}`), 0],
		["list", ["- Item", ...body.map((l) => ` ${l}`)], 1],
	])("keeps the marker as body text in a %s", (_, lines, openLine) => {
		const closeLine = lines.length - 1;
		expect(listTdslFenceRanges(lines)).toMatchObject([{ openLine, closeLine }]);
		expect(findTdslFenceAtCursor(lines, openLine + 4).status).toBe("found");
	});

	it("keeps the marker as body text in a quote opened after a list marker", () => {
		const lines = [
			"- >    ~~~tdsl",
			"  >    body",
			"  >     ~~~",
			"  >    continued",
			"  > ~~~",
		];
		expect(listTdslFenceRanges(lines)).toMatchObject([{ closeLine: 4 }]);
	});

	it("closes a fence in a list nested in a quote after a list marker", () => {
		const lines = ["- > - ~~~tdsl", "  >   body", "  >      ~~~"];
		expect(listTdslFenceRanges(lines)).toMatchObject([{ closeLine: 2 }]);
	});

	it("closes 3 columns past a quoted list item's content column", () => {
		const lines = ["> - item", ">   ~~~tdsl", ">   body", ">      ~~~"];
		expect(listTdslFenceRanges(lines)).toMatchObject([{ closeLine: 3 }]);
	});

	it("does not close 4 columns past a quoted list item's content column", () => {
		const lines = ["> - item", ">   ~~~tdsl", ">   body", ">       ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});
});

describe("close fence followed by non-ASCII whitespace (#598)", () => {
	it.each([
		["U+00A0", " "],
		["U+3000", "　"],
		["a space then U+00A0", "  "],
	])("keeps a marker followed by %s as body text", (_, tail) => {
		const lines = ["~~~tdsl", "body", `~~~${tail}`, "continued", "~~~"];
		expect(listTdslFenceRanges(lines)).toMatchObject([{ closeLine: 4 }]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it("closes a marker followed by spaces and tabs", () => {
		const lines = ["~~~tdsl", "body", "~~~ \t "];
		expect(listTdslFenceRanges(lines)).toMatchObject([{ closeLine: 2 }]);
	});
});

describe("line outside the list item cannot continue its quote (#606)", () => {
	const lines = [
		"- > ~~~tdsl",
		'  > timeline "Demo" { unit year; range 0..100; }',
		" > // Outside quote",
		" > ~~~",
		"Outside body",
		" > ~~~",
	];

	it("ends the unclosed fence at the first line that leaves the item", () => {
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "missing-close",
		});
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({
			status: "not-in-block",
		});
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it.each(["- - > ~~~tdsl", "1. > ~~~tdsl", "  - > ~~~tdsl"])(
		"measures the item column of %s",
		(open) => {
			expect(listTdslFenceRanges([open, "  > ~~~"])).toEqual([]);
		},
	);
});

describe("HTML in a quote opened behind a list marker hides fences (#682)", () => {
	const fence = ["~~~tdsl", "body", "~~~"];
	const quoted = fence.map((l) => `  > ${l}`);

	it.each(["<pre>", "<script>", "<div>", "<span>"])(
		"hides a fence in the quote after `- > %s`",
		(opener) => {
			const lines = [`- > ${opener}`, ...quoted];
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 2)).toEqual({
				status: "not-in-block",
			});
		},
	);

	it("resolves the quote behind a list inside an outer quote", () => {
		const lines = ["> - > <pre>", ...fence.map((l) => `>   > ${l}`)];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it.each(["<pre>", "<div>"])(
		"detects a fence after leaving the quote of `- > %s`",
		(opener) => {
			const inItem = [`- > ${opener}`, ...fence.map((l) => `  ${l}`)];
			expect(listTdslFenceRanges(inItem)).toEqual([
				{ openLine: 1, closeLine: 3, prefix: "  " },
			]);
			const topLevel = [`- > ${opener}`, "", ...fence];
			expect(listTdslFenceRanges(topLevel)).toEqual([
				{ openLine: 2, closeLine: 4, prefix: "" },
			]);
			expect(findTdslFenceAtCursor(topLevel, 3).status).toBe("found");
		},
	);

	it("ends the block on a quoted line short of the item's content column", () => {
		const lines = ["- > <pre>", ...fence.map((l) => `> ${l}`)];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 1, closeLine: 3, prefix: "> " },
		]);
	});

	it("ends the raw block at its closing tag inside the quote", () => {
		const lines = ["- > <pre>", "  > </pre>", ...quoted];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "  > " },
		]);
	});
});

describe("U+00A0 line short of the list item column is not blank (#683)", () => {
	it.each([
		["list item", ["- ~~~tdsl", "  body"], "", "  ~~~"],
		["quoted list item", ["> - ~~~tdsl", ">   body"], "> ", ">   ~~~"],
	])("%s: ends the fence at the U+00A0 line", (_, head, quote, close) => {
		const lines = [...head, `${quote}\u00a0`, close];
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "missing-close",
		});
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it.each([
		["list item", ["- ~~~tdsl", "  body", "", "  ~~~"]],
		["list item, CR-only line", ["- ~~~tdsl", "  body", "\r", "  ~~~"]],
		["quoted list item", ["> - ~~~tdsl", ">   body", "> ", ">   ~~~"]],
	])("%s: keeps the fence across a blank line", (_, lines) => {
		expect(findTdslFenceAtCursor(lines, 1)).toMatchObject({
			status: "found",
			range: { openLine: 0, closeLine: 3 },
		});
	});
});

describe("line outside a child list inside a quote ends the fence (#660)", () => {
	const lines = [
		"- > - ~~~tdsl",
		'  >   timeline "T" { unit year; range 0..100; }',
		"  > // outside",
		"  >   ~~~",
	];

	it("ends the unclosed fence at the first line short of the child list column", () => {
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "missing-close",
		});
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({
			status: "not-in-block",
		});
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it.each([
		["- > - ~~~tdsl", "  >   body", "  >", "  >     > quoted", "  >   ~~~"],
		["> - > - ~~~tdsl", ">   >   body", ">   >", ">   >   end", ">   >   ~~~"],
		["- > > - ~~~tdsl", "  > >   body", "  > >", "  > >   end", "  > >   ~~~"],
	])("keeps a block wholly inside the child list: %s", (...block) => {
		expect(listTdslFenceRanges(block)).toMatchObject([
			{ openLine: 0, closeLine: 4 },
		]);
	});

	it("counts what a tab covers beyond the quote marker's column", () => {
		expect(
			listTdslFenceRanges(["- > - ~~~tdsl", "   >\tbody", "  >   ~~~"]),
		).toMatchObject([{ openLine: 0, closeLine: 2 }]);
	});

	it("treats a U+00A0 line outside the child list as text", () => {
		const block = ["- > - ~~~tdsl", "  >   body", "  >  ", "  >   ~~~"];
		expect(findTdslFenceAtCursor(block, 2)).toEqual({
			status: "not-in-block",
		});
		expect(listTdslFenceRanges(block)).toEqual([]);
	});
});

describe("quotes and lists alternating on the open line (#706)", () => {
	it.each([
		[["- > - > ~~~tdsl", "  >   > timeline {}", "  >   > ~~~"], "  >   > "],
		[
			["> - > - > ```tdsl", ">   >   > timeline {}", ">   >   > ```"],
			">   >   > ",
		],
		[
			["- > - > - ~~~tdsl", "  >   >   timeline {}", "  >   >   ~~~"],
			"  >   >   ",
		],
	])("finds the tdsl block: %j", (lines, prefix) => {
		const range = { openLine: 0, closeLine: 2, prefix };
		expect(listTdslFenceRanges(lines)).toEqual([range]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "found",
			range,
		});
	});

	it("treats a tdsl fence inside another language's block as its body", () => {
		const lines = [
			"- > - > ~~~js",
			"  >   > ~~~tdsl",
			"  >   > timeline {}",
			"  >   > ~~~",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({
			status: "not-in-block",
		});
	});

	it.each([
		"  >   outer quote only",
		"  > - short of the inner list",
		"outside",
		"",
	])("ends an unclosed block at a line leaving a container: %j", (leaving) => {
		const lines = [
			"- > - > ~~~js",
			"  >   > body",
			leaving,
			"~~~tdsl",
			"timeline {}",
			"~~~",
		];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 3, closeLine: 5 },
		]);
	});

	it("does not close on a marker indented 4+ columns in the container", () => {
		const lines = [
			"- > - > ~~~tdsl",
			"  >   >     ~~~",
			"  >   > timeline {}",
			"  >   > ~~~",
		];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 0, closeLine: 3 },
		]);
	});
});

describe("fence after a list continuation line (#710)", () => {
	const block = (quote: string, pad: number) => [
		`${quote}- item`,
		`${quote}  continuation`,
		quote.trimEnd(),
		`${quote}${" ".repeat(pad)}~~~tdsl`,
		`${quote}${" ".repeat(pad)}body`,
		`${quote}${" ".repeat(pad)}~~~`,
	];

	it.each(["", "> "])(
		"finds the fence 2 columns past the content column (quote %j)",
		(quote) => {
			const lines = block(quote, 4);
			const range = { openLine: 3, closeLine: 5, prefix: `${quote}    ` };
			expect(listTdslFenceRanges(lines)).toEqual([range]);
			expect(findTdslFenceAtCursor(lines, 4)).toEqual({
				status: "found",
				range,
			});
		},
	);

	it.each(["", "> "])(
		"keeps 4 columns past the content column as code (quote %j)",
		(quote) => {
			const lines = block(quote, 6);
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 4)).toEqual({
				status: "not-in-block",
			});
		},
	);

	it("ends the item at a shallow line after a blank line", () => {
		const lines = ["- item", "", " para", "", "    ~~~tdsl", "    ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it.each([
		[["- item", "lazy", "", "    ~~~tdsl", "    ~~~"], 3],
		[["- a", "  - b", "  lazy", "", "      ~~~tdsl", "      ~~~"], 4],
	])("passes over a lazy continuation line: %j", (lines, openLine) => {
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine, closeLine: openLine + 1 },
		]);
	});

	it.each(["", "> "])(
		"ends the item at a shallow paragraph or heading (quote %j)",
		(quote) => {
			for (const body of [
				["- item", "", " para", " para2", ""],
				["- item", " # Heading", ""],
				["123. item", "  continuation", ""],
			]) {
				const lines = [...body, "    ~~~tdsl", "    ~~~"].map(
					(line) => `${quote}${line}`,
				);
				expect(listTdslFenceRanges(lines)).toEqual([]);
			}
		},
	);

	it("leaves a fence short of the content column outside the item", () => {
		const lines = [
			"123. item",
			"  continuation",
			"",
			"   ~~~tdsl",
			"body",
			"~~~",
		];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 3, closeLine: 5 },
		]);
	});

	it("falls back to the outer item when the inner one has ended", () => {
		const lines = ["- a", "  - b", "", "  para", "", "    ~~~tdsl", "    ~~~"];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 5, closeLine: 6 },
		]);
	});
});

describe("code indent after an outer quote (#711)", () => {
	it.each([
		[["- >     ~~~tdsl", "  >     body", "  >     ~~~"]],
		[[">     > ~~~tdsl", ">     > body", ">     > ~~~"]],
		[["> - >     ~~~tdsl", ">   >     body", ">   >     ~~~"]],
		[["- >     > ~~~tdsl", "  >     > body", "  >     > ~~~"]],
		[["- >\t    ~~~tdsl", "  >\t    body", "  >\t    ~~~"]],
	])("is not a tdsl block: %j", (lines) => {
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 1)).toEqual({
			status: "not-in-block",
		});
		expect(isInsideCodeBlock(lines, 0, 8)).toBe(true);
	});

	it.each([
		[["- >    ~~~tdsl", "  >    body", "  >    ~~~"], 0],
		[[">    > ~~~tdsl", ">    > body", ">    > ~~~"], 0],
		[["> - item", ">     > ~~~tdsl", ">     > body", ">     > ~~~"], 1],
	])("keeps the block: %j", (lines, openLine) => {
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine, closeLine: openLine + 2 },
		]);
		expect(findTdslFenceAtCursor(lines, openLine + 1)).toMatchObject({
			status: "found",
		});
	});
});

describe("list marker inside a pre body (#716)", () => {
	it("does not treat the pre body as a list item", () => {
		const lines = [
			"<pre>",
			"- item",
			"</pre>",
			"",
			"    ~~~tdsl",
			"    body",
			"    ~~~",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 5)).toEqual({
			status: "not-in-block",
		});
	});

	it("keeps the block for a real list item", () => {
		const lines = ["- item", "", "    ~~~tdsl", "    body", "    ~~~"];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 2, closeLine: 4 },
		]);
	});
});

describe("list marker inside a comment or a quoted pre body (#763)", () => {
	const code = ["    ~~~tdsl", "    body", "    ~~~"];

	it.each([
		["HTML comment", ["<!--", "- item", "-->", "", ...code]],
		["Obsidian comment", ["%%", "- item", "%%", "", ...code]],
		[
			"quoted pre",
			[
				"> <pre>",
				"> - item",
				"> </pre>",
				"> ",
				">     ~~~tdsl",
				">     body",
				">     ~~~",
			],
		],
	])("does not treat the %s body as a list item", (_name, lines) => {
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 5)).toEqual({
			status: "not-in-block",
		});
	});

	it("does not bound a later fence by a list item in a comment", () => {
		const lines = ["<!--", "- item", "-->", "", "  ~~~tdsl", "body", "  ~~~"];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 4, closeLine: 6 },
		]);
	});

	it("keeps the block for a real quoted list item", () => {
		const lines = [
			"> - item",
			"> ",
			">     ~~~tdsl",
			">     body",
			">     ~~~",
		];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 2, closeLine: 4 },
		]);
	});

	it.each([["# heading"], ["note"]])(
		"keeps the item ended by a top-level comment holding %s",
		(body) => {
			const lines = ["- item", "<!--", body, "-->", "", ...code];
			expect(listTdslFenceRanges(lines)).toEqual([]);
		},
	);

	it("keeps the item open across an indented comment", () => {
		const lines = ["- item", "  <!--", "  # heading", "  -->", "", ...code];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 5, closeLine: 7 },
		]);
	});

	it("keeps the block after a comment inside a real list item", () => {
		const lines = ["- item", "  <!--", "  note", "  -->", "", ...code];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 5, closeLine: 7 },
		]);
	});
});

describe("HTML opened behind list, quote and child list markers (#718)", () => {
	it.each(["pre", "div"])("hides the fence inside %s", (tag) => {
		const lines = [
			`- > - <${tag}>`,
			"  >   ~~~tdsl",
			"  >   body",
			"  >   ~~~",
			`  >   </${tag}>`,
			"",
			"~~~tdsl",
			"real",
			"~~~",
		];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 6, closeLine: 8 },
		]);
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({
			status: "not-in-block",
		});
	});
});

describe("leaving the quoted child list ends its HTML block (#817)", () => {
	it.each(["pre", "div"])("finds the fence after %s", (tag) => {
		const lines = [`- > - <${tag}>`, "  > ~~~tdsl", "  > x", "  > ~~~"];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 1, closeLine: 3 },
		]);
		expect(findTdslFenceAtCursor(lines, 2)).toMatchObject({
			status: "found",
		});
	});

	it.each(["pre", "div"])(
		"keeps %s open on lines indented into the child list",
		(tag) => {
			const lines = [
				`- > - <${tag}>`,
				"  >   body",
				"  >   ~~~tdsl",
				"  >   x",
				"  >   ~~~",
			];
			expect(listTdslFenceRanges(lines)).toEqual([]);
		},
	);
});

describe("leaving the quoted child list ends its HTML comment (#823)", () => {
	it("finds the fence after the child list", () => {
		const lines = ["- > - <!--", "  > ~~~tdsl", "  > x", "  > ~~~"];
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 1, closeLine: 3 },
		]);
		expect(findTdslFenceAtCursor(lines, 2)).toMatchObject({
			status: "found",
		});
	});

	it("keeps hiding the fence on lines indented into the child list", () => {
		const lines = [
			"- > - <!--",
			"  >   body",
			"  >   ~~~tdsl",
			"  >   x",
			"  >   ~~~",
		];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("not-in-block");
	});
});

describe("indented code directly after a raw HTML block (#764)", () => {
	const code = ["    <!--", "", "~~~tdsl", "body", "~~~"];

	it.each([
		["paragraph before <pre>", ["paragraph", "<pre>", "abc", "</pre>"]],
		["blank before <pre>", ["paragraph", "", "<pre>", "abc", "</pre>"]],
		["one-line <pre>", ["paragraph", "<pre>abc</pre>"]],
	])("treats `<!--` as code text: %s", (_, before) => {
		const lines = [...before, ...code];
		const fence = before.length + 2;

		expect(isInsideCodeBlock(lines, before.length, 5)).toBe(true);
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: fence, closeLine: fence + 2 },
		]);
		expect(findTdslFenceAtCursor(lines, fence + 1).status).toBe("found");
	});
});

describe("blank line between indented code in different quotes (#765)", () => {
	it.each([
		["two separate quotes", [">     a", "", ">     b"]],
		["top-level code then a quote", ["    a", "", ">     b"]],
		["a quote then top-level code", [">     a", "", "    b"]],
		["empty quoted line between top-level code", ["    a", ">", "    b"]],
		["nested empty quote between quoted code", [">     a", "> >", ">     b"]],
	])("is outside the block: %s", (_, lines) => {
		expect(isInsideCodeBlock(lines, 1, 0)).toBe(false);
	});

	it.each([
		["quoted blank line", [">     a", ">", ">     b"]],
		["top-level blank line", ["    a", "", "    b"]],
		["quote opened on a list item line", ["- >     a", "  >", "  >     b"]],
		["`>` as top-level code text", ["    a", "", "    > b"]],
		["`>` as quoted code text", [">     a", ">", ">     > b"]],
	])("stays inside the block: %s", (_, lines) => {
		expect(isInsideCodeBlock(lines, 1, 0)).toBe(true);
	});

	it("does not continue the block across the gap at a line edge", () => {
		const lines = [">     a", "", ">     b"];

		expect(isInsideCodeBlock(lines, 0, lines[0]?.length ?? 0)).toBe(false);
		expect(isInsideCodeBlock(lines, 2, 0)).toBe(false);
	});
});

describe("code span does not cross an ATX heading (#769)", () => {
	const rest = ["~~~tdsl", "timeline {}", "~~~", "-->"];

	it.each([
		["opened on a heading", ["# title `", "text <!-- `"]],
		["closed on a heading", ["text ` <!--", "# title `"]],
		["opened on a heading in a list item", ["- # title `", "  text <!-- `"]],
	])("keeps the comment: %s", (_, head) => {
		const lines = [...head, ...rest];

		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("not-in-block");
	});

	it("keeps the comment inside a quote", () => {
		const lines = [
			"> # title `",
			"> text <!-- `",
			...rest.map((line) => `> ${line}`),
		];

		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("not-in-block");
	});

	it.each([
		["a sibling ordered item", ["1. text `", "2. # title <!-- `"]],
		["an ordered list starting at 1", ["text `", "1. # title <!-- `"]],
	])("ends at a heading in %s", (_, head) => {
		const body = rest.map((line) => `   ${line}`);

		expect(listTdslFenceRanges([...head, ...body])).toEqual([]);
	});

	it.each([
		["closed on a lazy `2.` line", ["text ` <!--", "2. # title `"]],
		["opened on a lazy `2.` line", ["text", "2. # title `", "<!-- `"]],
		["closed on a deeply indented line", ["text ` <!--", "    - # title `"]],
	])("keeps a span that is %s", (_, head) => {
		const lines = [...head, ...rest];

		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: head.length, closeLine: head.length + 2 },
		]);
	});

	it("still spans the lines of a paragraph", () => {
		const lines = ["title `", "text <!-- `", ...rest];

		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 2, closeLine: 4 },
		]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it.each(["***", "==="])("does not span a %j line (#773)", (middle) => {
		const lines = ["title `", middle, "text <!-- `", ...rest];

		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 4)).toEqual({
			status: "not-in-block",
		});
	});

	it.each(["2. ***", "    - ***"])(
		"keeps the span across a %j continuation line (#773)",
		(middle) => {
			const lines = [
				"text ` <!--",
				middle,
				"more `",
				"~~~tdsl",
				"timeline {}",
				"~~~",
			];

			expect(listTdslFenceRanges(lines)).toMatchObject([
				{ openLine: 3, closeLine: 5 },
			]);
			expect(findTdslFenceAtCursor(lines, 4).status).toBe("found");
		},
	);
});

describe("U+00A0 line inside a multi-line code span (#770)", () => {
	const linesWith = (middle: string) => [
		"text `",
		middle,
		"more <!-- `",
		"~~~tdsl",
		"timeline {}",
		"~~~",
		"-->",
	];

	it.each(["\u00a0", "x"])(
		"keeps the code span open across a %j line",
		(line) => {
			const lines = linesWith(line);
			expect(listTdslFenceRanges(lines)).toMatchObject([
				{ openLine: 3, closeLine: 5 },
			]);
			expect(findTdslFenceAtCursor(lines, 4).status).toBe("found");
		},
	);

	it("ends the code span at a space-only line", () => {
		const lines = linesWith(" ");
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 4)).toEqual({
			status: "not-in-block",
		});
	});
});

describe("code span does not cross a quoted blank line or a sibling list item (#775)", () => {
	const fence = ["~~~tdsl", "timeline {}", "~~~", "-->"];
	const quoted = fence.map((line) => `> ${line}`);
	const listed = fence.map((line) => `  ${line}`);

	it.each([
		["quoted blank line", ["> text `", ">", "> text <!-- `", ...quoted], 4],
		["sibling bullet item", ["- text `", "- text <!-- `", ...listed], 3],
		[
			"sibling ordered item",
			["1. text `", "2. text <!-- `", ...fence.map((line) => `   ${line}`)],
			3,
		],
		[
			"sibling item in a quote",
			["> - text `", "> - text <!-- `", ...fence.map((line) => `>   ${line}`)],
			3,
		],
		["list after a paragraph", ["text `", "- text <!-- `", ...listed], 3],
	])("keeps the comment: %s", (_, lines, cursor) => {
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, cursor)).toEqual({
			status: "not-in-block",
		});
	});

	it.each([
		["same quoted paragraph", ["> text `", "> text <!-- `"], "> "],
		["ordered marker that cannot interrupt", ["text `", "2. <!-- `"], ""],
		["empty marker that cannot interrupt", ["text ` <!--", "*", "`"], ""],
		["list continuation line", ["- text `", "  text <!-- `"], "  "],
		[
			"marker behind a lazy ordered line",
			["text", "2. text ` <!--", "    - lazy `"],
			"   ",
		],
		["indented `>` as paragraph text", ["text ` <!--", "    >", "more `"], ""],
		["indented `> -` as paragraph text", ["text ` <!--", "    > - `"], ""],
		["quote opened on a list item", ["- > text ` <!--", "  > 2. `"], "  > "],
	])("keeps the span: %s", (_, head, prefix) => {
		const lines = [
			...head,
			...["~~~tdsl", "timeline {}", "~~~"].map((line) => prefix + line),
		];

		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: head.length, closeLine: head.length + 2 },
		]);
		expect(findTdslFenceAtCursor(lines, head.length + 1).status).toBe("found");
	});
});

describe("code span does not cross an interrupting HTML block (#793)", () => {
	const rest = [
		"",
		"~~~tdsl",
		"body",
		"~~~",
		"%%",
		"",
		"~~~tdsl",
		"real",
		"~~~",
	];

	it.each([
		["type 6", "<div>`</div>"],
		["raw pre", "<pre>`</pre>"],
		["processing instruction", "<? ` ?>"],
		["list continuation", "  <div>`</div>"],
	])("keeps the Obsidian comment open: %s", (_, html) => {
		const lines = ["text ` %%", html, ...rest];

		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 8, closeLine: 10 },
		]);
		expect(findTdslFenceAtCursor(lines, 4).status).toBe("not-in-block");
		expect(findTdslFenceAtCursor(lines, 9).status).toBe("found");
	});

	it.each([
		["inline tag", "<span>`</span>"],
		["indented continuation", "    <div>`</div>"],
		["indented literal quote", "    > <div>`</div>"],
	])("keeps the span inside the paragraph: %s", (_, closing) => {
		const lines = ["text ` %%", closing, ...rest];

		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 3, closeLine: 5 },
		]);
		expect(findTdslFenceAtCursor(lines, 4).status).toBe("found");
	});

	it("keeps the span on a lazy `2.` line in a quote inside a list item", () => {
		const lines = [
			"- > text ` %%",
			"  > 2. <div>`</div>",
			"  >",
			"  > ~~~tdsl",
			"  > timeline {}",
			"  > ~~~",
		];

		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 3, closeLine: 5 },
		]);
		expect(findTdslFenceAtCursor(lines, 4).status).toBe("found");
	});
});

describe("code span does not cross the start of a quote (#785)", () => {
	const fence = ["~~~tdsl", "timeline {}", "~~~", "-->"];

	it.each([
		["quote after a paragraph", ["text `", "> text <!-- `"], "> ", 3],
		["nested quote", ["> text `", "> > text <!-- `"], "> > ", 3],
		["quote inside a list item", ["- text `", "  > text <!-- `"], "  > ", 3],
	])("keeps the comment: %s", (_, head, prefix, cursor) => {
		const lines = [...head, ...fence.map((line) => prefix + line)];

		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, cursor)).toEqual({
			status: "not-in-block",
		});
	});

	it.each([
		["same quoted paragraph", ["> text `", "> text <!-- `"], "> "],
		["lazy line back into the quote", ["> text", "lazy `", "> <!-- `"], "> "],
	])("keeps the span: %s", (_, head, prefix) => {
		const lines = [
			...head,
			...["~~~tdsl", "timeline {}", "~~~"].map((line) => prefix + line),
		];

		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: head.length, closeLine: head.length + 2 },
		]);
		expect(findTdslFenceAtCursor(lines, head.length + 1).status).toBe("found");
	});
});

describe("HTML comment opened in a quote behind a list marker (#717)", () => {
	const lines = [
		"- > <!--",
		"  > ~~~tdsl",
		"  > body",
		"  > ~~~",
		"  > -->",
		"",
		"~~~tdsl",
		"real",
		"~~~",
	];

	it("hides the fence inside the comment but keeps the later one", () => {
		expect(listTdslFenceRanges(lines)).toMatchObject([
			{ openLine: 6, closeLine: 8 },
		]);
		expect(findTdslFenceAtCursor(lines, 2)).toEqual({
			status: "not-in-block",
		});
	});
});

describe("HTML comment in a quote behind a list marker ends with the quote (#816)", () => {
	it.each(["- > <!--", "- - > <!--", "> - > <!--"])(
		"%s: finds the fence after the quote, inside the same item",
		(opener) => {
			const indent = opener.startsWith("> ")
				? ">   "
				: " ".repeat(opener.indexOf(">"));
			const lines = [opener, `${indent}~~~tdsl`, `${indent}x`, `${indent}~~~`];
			expect(listTdslFenceRanges(lines)).toMatchObject([
				{ openLine: 1, closeLine: 3 },
			]);
			expect(findTdslFenceAtCursor(lines, 2).status).toBe("found");
		},
	);

	it("keeps hiding the fence while the lines stay in the quote", () => {
		const lines = ["- > <!--", "  > ~~~tdsl", "  > x", "  > ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 2).status).toBe("not-in-block");
	});
});

describe("a quoted blank line ends the paragraph before a lone-tag HTML block (#776)", () => {
	const body = ["~~~tdsl", "timeline {}", "~~~", "</custom>"];
	const quoted = body.map((line) => `> ${line}`);

	it.each([
		["in a quote", ["> before", ">", "> <custom>", ...quoted]],
		["in a nested quote", ["> > before", "> >", "> <custom>", ...quoted]],
		[
			"in a quote inside a list item",
			["- > before", "  >", "  > <custom>", ...body.map((l) => `  > ${l}`)],
		],
	])("opens the HTML block: %s", (_, lines) => {
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 4)).toEqual({
			status: "not-in-block",
		});
	});

	it.each([
		["no blank line", ["> before", "> <custom>", ...quoted]],
		["indented `>` as paragraph text", ["> before", "    >", ...quoted]],
		[
			"indented `>` before the tag",
			["> before", "    >", "> <custom>", ...quoted],
		],
	])("keeps the paragraph: %s", (_, lines) => {
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});
});

describe("a new quote or list item ends the paragraph before a lone-tag HTML block (#784)", () => {
	const quoted = ["> ~~~tdsl", "> timeline {}", "> ~~~", "> </span>"];
	const item = ["  ~~~tdsl", "  timeline {}", "  ~~~", "  </span>"];

	it.each([
		["a new quote", ["text", "> <span>", ...quoted]],
		["a sibling list item", ["- text", "- <span>", ...item]],
		["a list item after plain text", ["text", "- <span>", ...item]],
		[
			"a new item holding a quote",
			["- > text", "- > <span>", ...quoted.map((l) => `  ${l}`)],
		],
	])("opens the HTML block: %s", (_, lines) => {
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 3)).toEqual({
			status: "not-in-block",
		});
	});

	it.each([
		["the same quote", ["> text", "> <span>", ...quoted]],
		[
			"the same quote inside a list item",
			["- > text", "  > <span>", ...quoted.map((l) => `  ${l}`)],
		],
		["an ordered marker that cannot interrupt", ["text", "2. <span>", ...item]],
	])("keeps the paragraph: %s", (_, lines) => {
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});
});

describe("a list marker on an indented code line opens no item (#794)", () => {
	const fence = ["      ~~~tdsl", "      body", "      ~~~"];

	it.each([
		["marker", ["    - item", "", ...fence], 3],
		["plain text", ["    x item", "", ...fence], 3],
		[
			"quoted marker",
			["> text", "> ", ">     - item", "> ", ...fence.map((l) => `> ${l}`)],
			5,
		],
		[
			"later line of code opened on a list marker line",
			["-     code", "      - item", "", "        ~~~tdsl", "        ~~~"],
			4,
		],
	])("finds no block: %s", (_, lines, cursor) => {
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, cursor)).toEqual({
			status: "not-in-block",
		});
	});

	it.each([
		["real item", ["- item", "", "  ~~~tdsl", "  body", "  ~~~"]],
		[
			"item around a code line with a marker",
			["- item", "", "      - code", "", "  ~~~tdsl", "  body", "  ~~~"],
		],
		[
			"item whose content is indented code",
			["-     code", "", "  ~~~tdsl", "  body", "  ~~~"],
		],
	])("keeps the block: %s", (_, lines) => {
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
	});
});

describe("a thematic break is not a list item for a quote marker (#815)", () => {
	const fence = (indent: number) =>
		["> ~~~tdsl", "> x", "> ~~~"].map((l) => " ".repeat(indent) + l);

	it.each(
		["- - -", "* * *", "***"].flatMap((rule) =>
			[4, 5, 6].map((indent) => [rule, indent] as const),
		),
	)("finds no block after %s at indent %i", (rule, indent) => {
		const lines = [rule, "", ...fence(indent)];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 3)).toEqual({
			status: "not-in-block",
		});
	});

	it.each([
		["shallower than the item content", ["- item", " - - -", ""]],
		["after a blank line", ["- item", "", "***", ""]],
	])("finds no block after a break ends the list: %s", (_, head) => {
		expect(listTdslFenceRanges([...head, ...fence(4)])).toEqual([]);
	});

	it.each([
		["nested item", ["- - item", ""]],
		["break inside the item", ["- item", "", "  - - -", ""]],
		["break ending only the inner item", ["- - item", "  - - -", ""]],
	])("keeps a quote inside a real list item: %s", (_, head) => {
		expect(listTdslFenceRanges([...head, ...fence(4)])).toHaveLength(1);
	});
});

describe("a tab after a quote marker counts its columns for a close fence (#821)", () => {
	it.each([
		["tab and two spaces", ">\t  ~~~"],
		["five spaces", ">     ~~~"],
	])("keeps a fence 4 columns in as body: %s", (_, line) => {
		const lines = ["> ~~~tdsl", "> x", line, "> y", "> ~~~"];
		const range = { openLine: 0, closeLine: 4, prefix: "> " };
		expect(listTdslFenceRanges(lines)).toEqual([range]);
		expect(findTdslFenceAtCursor(lines, 3)).toEqual({ status: "found", range });
	});

	it.each([
		["fence on the marker line", [">\t- ~~~tdsl", ">\t  x", ">\t    ~~~"]],
		[
			"fence on a continuation line",
			[">\t- item", ">\t  ~~~tdsl", ">\t  x", ">\t    ~~~"],
		],
	])("counts the tab in a quoted item's column too: %s", (_, lines) => {
		expect(listTdslFenceRanges(lines).map((r) => r.closeLine)).toEqual([
			lines.length - 1,
		]);
	});

	it.each([
		["tab and one space", ">\t ~~~"],
		["four spaces", ">    ~~~"],
		["tab alone", ">\t~~~"],
	])("closes on a fence up to 3 columns in: %s", (_, line) => {
		const lines = ["> ~~~tdsl", "> x", line, "> y", "> ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 0, closeLine: 2, prefix: "> " },
		]);
	});

	it.each([
		["comment", ">\t  <!--"],
		["raw HTML", ">\t  <pre>"],
		["block HTML", ">\t  <div>"],
	])("ends a quoted item's %s where the item ends", (_, opener) => {
		const lines = [">\t- item", opener, "> ~~~tdsl", "> x", "> ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "> " },
		]);
	});

	it.each([
		["comment", ">\t- <!--"],
		["raw HTML", ">\t- <pre>"],
		["block HTML", ">\t- <div>"],
	])("keeps a fence inside a quoted item's %s as body", (_, opener) => {
		const lines = [opener, ">\t  ~~~tdsl", ">\t  x", ">\t  ~~~"];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});
});

describe("a thematic break ending only the inner item keeps the outer one (#822)", () => {
	const fence = (indent: number) =>
		["~~~tdsl", "x", "~~~"].map((l) => " ".repeat(indent) + l);

	it.each([
		["two levels", ["- - item", "  - - -", ""]],
		["three levels", ["- - - item", "    ***", ""]],
		["one level (control)", ["- item", "  - - -", ""]],
	])("finds an unquoted block in the outer item: %s", (_, head) => {
		const lines = [...head, ...fence(4)];
		expect(listTdslFenceRanges(lines)).toEqual([
			expect.objectContaining({ openLine: 3, closeLine: 5 }),
		]);
		expect(findTdslFenceAtCursor(lines, 4).status).toBe("found");
	});

	it("still reads 4 columns past the outer item as indented code", () => {
		expect(
			listTdslFenceRanges(["- - item", "  - - -", "", ...fence(6)]),
		).toEqual([]);
	});
});

describe("a line of only U+3000 or U+00A0 is not blank and ends a list item (#837)", () => {
	const openers = [
		["raw HTML", "- <pre>"],
		["comment", "- <!--"],
	] as const;
	const doc = (opener: string, middle: string) => [
		opener,
		middle,
		"  ~~~tdsl",
		"  x",
		"  ~~~",
	];
	const cases = (middles: readonly (readonly [string, string])[]) =>
		openers.flatMap(([kind, opener]) =>
			middles.map(([name, middle]) => [kind, name, opener, middle] as const),
		);

	it.each(
		cases([
			["U+3000", "\u3000"],
			["U+00A0", "\u00a0"],
			["quoted U+3000", "> \u3000"],
		]),
	)("ends the item's %s at a %s line", (_, __, opener, middle) => {
		const lines = doc(opener, middle);
		expect(listTdslFenceRanges(lines)).toEqual([
			{ openLine: 2, closeLine: 4, prefix: "  " },
		]);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});

	it.each(
		cases([
			["space", " "],
			["tab", "\t"],
		]),
	)("keeps the item's %s open across a %s line", (_, __, opener, middle) => {
		expect(listTdslFenceRanges(doc(opener, middle))).toEqual([]);
	});

	const code = ["", "    ~~~tdsl", "    x", "    ~~~"];

	it.each([
		["raw HTML", "- <pre>", "\u3000"],
		["raw HTML", "- <pre>", "\u00a0"],
		["raw HTML", "- <pre>", "b"],
		["comment", "- <!--", "\u3000"],
		["comment", "- <!--", "\u00a0"],
		["block HTML", "- <div>", "\u3000"],
		["block HTML", "- <div>", "b"],
	])("reads 4 columns after the item's %s ended as code: %j %j", (...row) => {
		const [, opener, middle] = row;
		expect(listTdslFenceRanges([opener, middle, ...code])).toEqual([]);
	});

	it("keeps the item open after a lazy line ending an inline comment", () => {
		expect(listTdslFenceRanges(["- text <!--", "lazy -->", ...code])).toEqual([
			expect.objectContaining({ openLine: 3, closeLine: 5 }),
		]);
	});
});

describe("a line of only U+3000 or U+00A0 is body text around indented code (#838)", () => {
	it.each([
		["U+3000", "\u3000", false],
		["U+00A0", "\u00a0", false],
		["quoted U+3000", "> \u3000", false],
		["space", " ", true],
	] as const)("%s line", (name, middle, expected) => {
		const quote = name.startsWith("quoted") ? "> " : "";
		const first = `${quote}    a`;
		const last = `${quote}    b`;
		expect(isInsideCodeBlock([first, middle, last], 1, 1)).toBe(expected);
		expect(isInsideCodeBlock([middle, last], 1, 2)).toBe(expected);
	});

	it("does not continue a code block across a U+3000 line", () => {
		const lines = ["    a", "\u3000", "    b"];
		expect(isInsideCodeBlock(lines, 0, lines[0]?.length ?? 0)).toBe(false);
	});

	it("reads a --- under a U+3000 line as a setext underline", () => {
		expect(isInsideCodeBlock(["\u3000", "---", "    b"], 2, 2)).toBe(true);
	});
});

describe("a marker that cannot interrupt a paragraph opens no item (#841)", () => {
	const code = ["", "    ~~~tdsl", "    body", "    ~~~"];

	it.each([
		["ordered marker", ["text", "10. item"]],
		["second ordered line", ["text", "10. item", "11. item"]],
		["quoted marker", ["> text", "> 10. item"]],
	])("%s after a paragraph", (_name, head) => {
		const quote = head[0]?.startsWith("> ") ? "> " : "";
		const lines = [...head, ...code.map((l) => quote + l)];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, head.length + 2)).toEqual({
			status: "not-in-block",
		});
		expect(containerPrefixAt(lines, 1, 8)).toBe(quote);
	});

	it.each([
		["after a blank line", ["", "10. item"]],
		["after a one-line comment", ["<!-- c -->", "10. item"]],
		["after a comment block", ["<!--", "c", "-->", "10. item"]],
		["after an Obsidian comment", ["%%", "c", "%%", "10. item"]],
		["outside the paragraph's quote", ["> text", "10. item"]],
		["on the next item after a comment", ["<!-- c -->", "10. a", "11. item"]],
		["on the next item after %%", ["%% c %%", "10. a", "11. item"]],
		["after a table", ["| a |", "| - |", "10. item"]],
		["after a table row", ["| a |", "|:-:|", "| b |", "10. item"]],
	])("still opens a list %s", (_name, head) => {
		const lines = [...head, ...code];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, head.length + 2).status).toBe("found");
		expect(containerPrefixAt(lines, head.length - 1, 8)).toBe("    ");
	});

	it.each([["- <!-- c -->"], ["- %% c %%"]])(
		"still opens a list after a comment in an item: %s",
		(opener) => {
			const lines = [opener, "  10. item", ...code.map((l) => `  ${l}`)];
			expect(listTdslFenceRanges(lines)).toHaveLength(1);
			expect(containerPrefixAt(lines, 1, 10)).toBe(" ".repeat(6));
		},
	);
});

describe("a list in a deeper quote does not leak into the outer quote (#842)", () => {
	const code = [">", ">     ~~~tdsl", ">     body", ">     ~~~"];

	it.each([
		["a list", "> > - item"],
		["plain text", "> > plain"],
	])(
		"reads the outer quote's indented code as code after %s",
		(_name, head) => {
			const lines = [head, ...code];
			expect(listTdslFenceRanges(lines)).toEqual([]);
			expect(findTdslFenceAtCursor(lines, 3)).toEqual({
				status: "not-in-block",
			});
			expect(containerPrefixAt(lines, 3, 10)).toBe("> ");
		},
	);

	it("still opens a list of the same quote", () => {
		const lines = ["> - item", ...code];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, 3).status).toBe("found");
	});
});

describe("a quote after a lazy list continuation line (#843)", () => {
	const quoted = ["    > ~~~tdsl", "    > body", "    > ~~~"];

	it("finds the fence in the item's quote", () => {
		const lines = ["- item", "lazy", "", ...quoted];
		expect(listTdslFenceRanges(lines)).toHaveLength(1);
		expect(findTdslFenceAtCursor(lines, 4).status).toBe("found");
	});

	it("keeps a 4-column quote outside a list as code", () => {
		const lines = ["plain", "lazy", "", ...quoted];
		expect(listTdslFenceRanges(lines)).toEqual([]);
		expect(findTdslFenceAtCursor(lines, 4)).toEqual({
			status: "not-in-block",
		});
	});

	it("keeps a quote short of the item's content column as code", () => {
		const lines = ["1234567. item", "", ...quoted];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});

	it("keeps it as code when the item ended before the unindented line", () => {
		const lines = ["- item", "", "paragraph", "", ...quoted];
		expect(listTdslFenceRanges(lines)).toEqual([]);
	});
});
