/**
 * Starter `.tdsl` snippets offered by the "Insert timeline template" command.
 *
 * Kept free of Obsidian and WASM imports so the template bodies and the text
 * that actually gets inserted stay unit-testable — the SuggestModal that picks
 * one lives in main.ts.
 *
 * Every body must satisfy the DSL invariants documented in CLAUDE.md:
 * properties inside `timeline { … }` end with `;`, ranges are `start..end`,
 * `span` / `event` / `event_range` take a trailing `;` after their block, and
 * `lane` / `group` declarations take none.
 */
import {
	containerPrefixAt,
	isInsideCodeBlock,
	isInsideFrontmatter,
	listTdslFenceRanges,
} from "./fence";

export interface TimelineTemplate {
	/** Stable key used in tests; not shown to the user. */
	id: string;
	/** Primary line in the picker. */
	name: string;
	/** Secondary line in the picker. */
	description: string;
	/** DSL source, without the surrounding code fence. */
	body: string;
}

export const TIMELINE_TEMPLATES: readonly TimelineTemplate[] = [
	{
		id: "history",
		name: "Historical eras",
		description: "Dynasties or periods on parallel lanes, with point events",
		body: `timeline "Japanese History" {
    title "Nara to Edo";
    unit year;
    range 710..1868;
    color_map {
        imperial: "#8b5cf6";
        military: "#ef4444";
    }
}

lane "Imperial court" as court { kind dynasty; order 10; }
lane "Military rule" as bakufu { kind dynasty; order 20; }

span court 710..794 "Nara period" { id "span:court:710"; tags ["imperial"]; };
span court 794..1185 "Heian period" { id "span:court:794"; tags ["imperial"]; };
span bakufu 1603..1868 "Edo period" {
    id "span:bakufu:1603";
    tags ["military"];
    note "Sakoku era";
};

event bakufu 1600 "Battle of Sekigahara" { id "event:bakufu:1600"; };
`,
	},
	{
		id: "project",
		name: "Project plan",
		description: "Phases as spans plus milestones, with an open-ended `now`",
		body: `//! grid: year
//! events: on
timeline "Project plan" {
    title "Roadmap";
    unit year;
    range 2024..2028;
    color_map {
        build: "#3366cc";
        ship: "#16a34a";
    }
}

lane "Development" as dev { kind custom; order 10; }
lane "Release" as rel { kind custom; order 20; }

span dev 2024..2026 "Prototype" { id "span:dev:2024"; tags ["build"]; };
span dev 2026..now "Current phase" { id "span:dev:2026"; tags ["build"]; };

event rel 2025 "Alpha" { id "event:rel:2025"; tags ["ship"]; };
event rel 2027 "1.0 release" { id "event:rel:2027"; tags ["ship"]; };
`,
	},
	{
		id: "biography",
		name: "Life of a person",
		description: "One lane per person, with life span and key moments",
		body: `timeline "A life" {
    title "Biography";
    unit year;
    range 1850..1935;
}

lane "Person" as p { kind person; order 10; }

span p 1856..1915 "Lifetime" {
    id "span:p:1856";
    color "#4682B4";
};

event p 1879 "Graduated" { id "event:p:1879"; };
event p 1890 "Moved abroad" {
    id "event:p:1890";
    note "Reason worth remembering";
};
event_range p 1901..1908 "Major work" { id "event_range:p:1901"; };
`,
	},
	{
		id: "reading",
		name: "Reading log",
		description: "Books read over time, grouped by genre",
		body: `//! table: on
timeline "Reading log" {
    title "Books";
    unit month;
    range 2026-01..2026-12;
    color_map {
        fiction: "#8b5cf6";
        nonfiction: "#0ea5e9";
    }
}

group "By genre" {
    lane "Fiction" as fic { kind custom; order 10; }
    lane "Non-fiction" as non { kind custom; order 20; }
}

span fic 2026-01..2026-03 "A long novel" { id "span:fic:2026"; tags ["fiction"]; };
span non 2026-02..2026-04 "A history book" {
    id "span:non:2026";
    tags ["nonfiction"];
    link "https://example.com/book";
};

event fic 2026-06 "Finished a short story" { id "event:fic:2026"; tags ["fiction"]; };
`,
	},
] as const;

/**
 * Wraps a template body in a `tdsl` code fence, ready to drop into a note.
 *
 * Always ends with a newline so the fence never runs into whatever text
 * follows the cursor.
 */
export function renderTemplateSnippet(template: TimelineTemplate): string {
	const body = template.body.endsWith("\n")
		? template.body
		: `${template.body}\n`;
	return `\`\`\`tdsl\n${body}\`\`\`\n`;
}

/**
 * Renders the snippet for insertion at the editor's cursor.
 *
 * A fence only opens when it starts a line, so when text precedes the cursor
 * the snippet is prefixed with a newline to keep the opening fence on its own
 * line instead of gluing it onto the existing text. Inside a list item the
 * whole fence is indented to the item's content column; inside a blockquote or
 * callout every line repeats the quote markers.
 *
 * Returns `null` when the cursor is inside an existing code block: the
 * snippet's closing fence would end that block early (#575). Also `null` inside
 * YAML frontmatter, where the snippet would break the note's metadata (#589),
 * and inside a comment or raw HTML block, where the inserted fence would not be
 * recognised (#592).
 */
export function renderTemplateInsertion(
	template: TimelineTemplate,
	editor: CursorLineSource,
): string | null {
	const { line, ch } = editor.getCursor();
	const lines = editor.getValue().split("\n");
	if (isInsideFrontmatter(lines, line, ch)) return null;
	if (isInsideCodeBlock(lines, line, ch)) return null;
	const snippet = renderTemplateSnippet(template);
	const before = editor.getLine(line).slice(0, ch);
	const prefix = containerPrefixAt(lines, line, ch);
	let text = before.length > 0 ? `\n${snippet}` : snippet;
	if (prefix !== "") {
		// Repeat the prefix so later lines stay in the same list or quote (#607,
		// #618). Blank lines keep the `>` markers but no trailing whitespace.
		const body = snippet
			.trimEnd()
			.split("\n")
			.map((l) => (l === "" ? prefix.trimEnd() : prefix + l));
		text = `\n${body.join("\n")}`;
		// Text after the cursor continues the container on its own line; at the end
		// of the line, a trailing newline would only add a blank line to it.
		if (ch < editor.getLine(line).length) text += `\n${prefix}`;
	}
	// Probe the resulting document with the same scanner that detects fences, so
	// insertion and detection cannot disagree about hidden regions.
	const result = [...lines];
	result[line] = before + text + editor.getLine(line).slice(ch);
	const openLine = before.length > 0 ? line + 1 : line;
	const detected = listTdslFenceRanges(result.join("\n").split("\n")).some(
		(range) => range.openLine === openLine,
	);
	return detected ? text : null;
}

/** The slice of Obsidian's `Editor` that `renderTemplateInsertion` reads. */
export interface CursorLineSource {
	getCursor(): { line: number; ch: number };
	getLine(line: number): string;
	getValue(): string;
}

/**
 * Filters the templates for the "Insert timeline template" picker.
 *
 * An empty (or whitespace-only) query yields every template, in declaration
 * order. Otherwise a template matches when the query appears in its name or
 * its description; the id is deliberately not searched, since it is an
 * internal key the user never sees. Matching is case-insensitive and matches
 * substrings, so a partial word typed into the picker still narrows the list.
 *
 * Returns a fresh array so callers can hand it to a consumer that mutates or
 * sorts the result without disturbing `TIMELINE_TEMPLATES`.
 */
export function filterTemplates(query: string): TimelineTemplate[] {
	const q = query.toLowerCase().trim();
	if (!q) return [...TIMELINE_TEMPLATES];
	return TIMELINE_TEMPLATES.filter(
		(t) =>
			t.name.toLowerCase().includes(q) ||
			t.description.toLowerCase().includes(q),
	);
}
