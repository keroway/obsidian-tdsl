export interface TdslFenceRange {
	openLine: number;
	closeLine: number;
	/**
	 * The nesting prefix captured from the opening fence line (e.g. `"> "` for
	 * a callout, `"  "` for an indented list item, `""` for a top-level
	 * block). Body lines repeat this prefix in Markdown source; callers that
	 * feed the body to the WASM parser must strip it first and restore it
	 * afterwards (see `extractFenceBody` / `planFenceTransform` in utils.ts).
	 */
	prefix: string;
}

export type TdslFenceResult =
	| { status: "found"; range: TdslFenceRange }
	| { status: "not-in-block" }
	| { status: "missing-close" };

// Matches any fenced-code-block marker line: an optional run of blockquote
// markers (`>`) and/or leading whitespace, the fence marker itself, and the
// info string. The prefix keeps tdsl blocks nested inside callouts (`> `) or
// indented list items recognizable.
//
// The fence marker follows CommonMark: three or more backticks *or* three or
// more tildes. Obsidian's code block processor accepts every one of these
// variants, so the format command has to recognize the same set — otherwise a
// block renders fine but cannot be formatted.
//
// A list item marker (`- `, `1. `) may directly precede the opening fence
// (`- ~~~tdsl`); the fence then starts the item's content. Only the open line
// carries the marker — body and close lines are indented under it.
//
// Nested markers may share the open line (`- - ~~~tdsl`, #523); the
// continuation indent is the width of all of them.
//
// A blockquote may follow the list marker (`- > ~~~tdsl`): the item then
// starts with a quote that holds the fence (#520).
//
// Quotes and list markers may keep alternating (`- > - > ~~~tdsl`, #706).
//
// Capture groups: 1 = nesting prefix, 2 = list marker (optional), 3 = quote and
// list markers after the first list marker (optional), 4 = fence marker,
// 5 = info string.
const FENCE_RE =
	/^([ \t]*(?:>[ \t]*)*)((?:(?:[-*+]|\d{1,9}[.)])[ \t]+)+)?((?:>[ \t]*|(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(`{3,}|~{3,})[ \t]*(.*)$/;

/** Group 3 shapes `findClose` handles itself: quotes, then list markers. */
const QUOTES_THEN_LISTS_RE = /^(?:>[ \t]*)*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*$/;

interface Fence {
	/**
	 * Prefix repeated on body/close lines. A list marker on the open line is
	 * replaced by spaces of the same width (the item's continuation indent).
	 */
	prefix: string;
	/** The open line starts with a list item marker. */
	listMarker: boolean;
	/** A blockquote follows the list marker (`- > ~~~`); the quote holds the fence. */
	quoteAfterList: boolean;
	/** A quote follows a list that follows a quote (`- > - > ~~~`, #706). */
	alternating: boolean;
	/** "`" or "~" — open and close must use the same character. */
	char: string;
	/** Number of marker characters; a close fence needs at least as many. */
	length: number;
	/** Info string after the marker, trimmed. */
	info: string;
	/**
	 * Only spaces/tabs follow the marker, as a close fence requires. `info` alone
	 * cannot tell: `trim()` also drops U+00A0, which is body text (#598).
	 */
	bare: boolean;
}

/**
 * Only spaces/tabs (and a CRLF's `\r`) make a blank line; `trim()` would also
 * drop U+00A0, which is body text (#683).
 */
const BLANK_LINE_RE = /^[ \t\r]*$/;

/** Display width of `text` from column 0; a tab advances to the next multiple of 4. */
function textColumns(text: string): number {
	let cols = 0;
	for (const ch of text) {
		cols += ch === "\t" ? 4 - (cols % 4) : 1;
	}
	return cols;
}

/** Columns of leading whitespace (tabs expanded as in `textColumns`). */
function leadingColumns(line: string): number {
	return textColumns(/^[ \t]*/.exec(line)?.[0] ?? "");
}

function parseFence(line: string): Fence | null {
	const m = FENCE_RE.exec(line);
	if (!m) return null;
	const listMarker = m[2] ?? "";
	// A list marker after the quote (`- > - ~~~`, #531) becomes continuation
	// indent, like the leading one.
	const afterQuotes = (m[3] ?? "").replace(/(?:[-*+]|\d{1,9}[.)])/g, (marker) =>
		" ".repeat(marker.length),
	);
	// Quotes after a list marker only make sense when a marker is present
	// (without one they already belong to group 1).
	if (afterQuotes !== "" && listMarker === "") return null;
	const marker = m[4] ?? "";
	const info = (m[5] ?? "").trim();
	// CommonMark: the info string of a backtick fence may not contain a
	// backtick (that would make it inline code, not a fence).
	if (marker.startsWith("`") && info.includes("`")) return null;
	return {
		prefix:
			(m[1] ?? "") +
			" ".repeat(
				textColumns((m[1] ?? "") + listMarker) - textColumns(m[1] ?? ""),
			) +
			afterQuotes,
		listMarker: listMarker !== "",
		quoteAfterList: afterQuotes !== "",
		alternating: !QUOTES_THEN_LISTS_RE.test(m[3] ?? ""),
		char: marker[0] ?? "",
		length: marker.length,
		info,
		bare: /^[ \t\r]*$/.test(m[5] ?? ""),
	};
}

/** Splits a nesting prefix into its blockquote markers and whitespace width. */
function splitPrefix(prefix: string): { quotes: string; indent: number } {
	const quotes = prefix.replace(/[ \t]/g, "");
	return { quotes, indent: textColumns(prefix) - quotes.length };
}

/**
 * Same container (identical `>` markers) and, per CommonMark, a close fence
 * may be indented up to 3 columns past the container's content column — not
 * past the open fence, which may itself be indented (#588). A shallower close
 * fence leaves the container, so it does not pair.
 */
function samePrefixContainer(
	open: Fence,
	candidate: Fence,
	topLevel: boolean,
	listIndent = 0,
	quoted?: { indent: number; column: number },
): boolean {
	if (candidate.prefix === open.prefix) return true;
	const o = splitPrefix(open.prefix);
	const c = splitPrefix(candidate.prefix);
	if (o.quotes !== c.quotes) return false;
	// Inside a blockquote both columns are measured after the `>` markers.
	if (quoted) {
		return quoted.indent >= quoted.column && quoted.indent <= quoted.column + 3;
	}
	// A top-level open fence indented 0-3 spaces is not inside any container
	// (4+ would be a list/code context), so a close fence may sit at any
	// column from 0 up, but its absolute indent is capped at 3 (#362).
	if (topLevel) return c.indent <= 3;
	const slack = o.quotes === "" ? (o.indent <= 3 ? o.indent : 0) : 1;
	// In a list item the close may sit down to the item's content column.
	const lower =
		listIndent >= 2 ? Math.min(o.indent - slack, listIndent) : o.indent - slack;
	// The item's content column, when known, bounds the close fence (#588).
	const column = listIndent >= 2 ? listIndent : o.indent;
	return c.indent >= lower && c.indent <= column + 3;
}

/**
 * A fence line only closes `open` when it repeats it with no info string. A
 * list marker (`- ~~~`) starts a new list item, so it is body text, never a
 * close fence.
 */
function closes(
	open: Fence,
	candidate: Fence,
	topLevel: boolean,
	listIndent: number,
	quoted?: { indent: number; column: number },
): boolean {
	return (
		!candidate.listMarker &&
		candidate.bare &&
		samePrefixContainer(open, candidate, topLevel, listIndent, quoted) &&
		candidate.char === open.char &&
		candidate.length >= open.length
	);
}

/** Number of leading blockquote markers (`>`) on a line. */
function quoteDepth(line: string): number {
	const m = /^[ \t]*(?:>[ \t]*)*/.exec(line);
	return (m?.[0].match(/>/g) ?? []).length;
}

const LIST_MARKER_RE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const LIST_ITEM_HEAD_RE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/;
/** Like `LIST_ITEM_HEAD_RE`, but spans every marker on the line (`- - `, #523). */
const NESTED_LIST_HEAD_RE = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)+/;

/** One quote or list marker with its leading whitespace; group 1 = the marker. */
const CONTAINER_TOKEN_RE = /[ \t]*(>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))/y;

/**
 * A list marker followed by 5+ columns of spaces/tabs: the item starts with
 * indented code. Returns the text up to and including that marker, or null.
 * Tabs count up to the next tab stop, not as one character (#712). With
 * `throughQuotes`, quote markers may precede it (`- > -     ~~~`).
 */
function listCodeHead(text: string, throughQuotes = false): string | null {
	// A sticky regex keeps `lastIndex`; restart from the head of this line.
	CONTAINER_TOKEN_RE.lastIndex = 0;
	for (;;) {
		const marker = CONTAINER_TOKEN_RE.exec(text)?.[1];
		if (marker === undefined) return null;
		if (marker === ">") {
			if (!throughQuotes) return null;
			continue;
		}
		const head = text.slice(0, CONTAINER_TOKEN_RE.lastIndex);
		const gap = /^[ \t]*/.exec(text.slice(head.length))?.[0] ?? "";
		const width = textColumns(head + gap) - textColumns(head);
		const rest = text.slice(head.length + gap.length);
		if (width >= 5 && /^\S/.test(rest)) return head;
	}
}

/**
 * Content column of the innermost list item opened on `text`, or null when the
 * line opens none. With 5+ columns after the marker the content starts one
 * column after it and the rest is indented code (#596).
 */
function listContentColumn(text: string): number | null {
	const code = listCodeHead(text);
	if (code !== null) return textColumns(code) + 1;
	const head = NESTED_LIST_HEAD_RE.exec(text);
	return head ? textColumns(head[0]) : null;
}

/**
 * Deepest content column, at most `maxColumn`, among the items opened on `line`
 * outside its innermost one (`- - item`), or 0 when none fits (#822).
 */
function outerItemColumn(line: string, maxColumn: number): number {
	const inner = listContentColumn(line) ?? 0;
	let head = "";
	let column = 0;
	for (;;) {
		const next = LIST_ITEM_HEAD_RE.exec(line.slice(head.length))?.[0];
		if (next === undefined) return column;
		head += next;
		const width = textColumns(head);
		if (width > maxColumn || width >= inner) return column;
		column = width;
	}
}

/** Removes leading blockquote markers (and one optional space after each). */
function stripQuotes(line: string): string {
	return line.replace(/^(?:[ \t]*>[ \t]?)+/, "");
}

/** Removes exactly `depth` leading blockquote markers, as `stripQuotes` does. */
function stripQuoteDepth(line: string, depth: number): string {
	return line.replace(new RegExp(`^(?:[ \\t]*>[ \\t]?){${depth}}`), () => "");
}

/**
 * Indent of the text after `depth` quote markers, less the one column the last
 * marker takes. A tab is measured from its column in the line, so what it covers
 * beyond that one column still counts (`stripQuoteDepth` drops it whole).
 */
function columnsAfterQuotes(line: string, depth: number): number {
	const quotes = new RegExp(`^(?:[ \\t]*>){${depth}}`).exec(line)?.[0] ?? "";
	const gap = /^[ \t]*/.exec(line.slice(quotes.length))?.[0] ?? "";
	return Math.max(0, textColumns(quotes + gap) - textColumns(quotes) - 1);
}

/**
 * The text after `depth` quote markers, indented by `columnsAfterQuotes`. Use it
 * where quoted columns are compared: unlike `stripQuotes`, it keeps the columns
 * a tab after `>` covers (#821).
 */
function textAfterQuotes(line: string, depth = quoteDepth(line)): string {
	if (depth === 0) return line;
	const rest = stripQuoteDepth(line, depth).replace(/^[ \t]*/, "");
	return " ".repeat(columnsAfterQuotes(line, depth)) + rest;
}

/**
 * A line that cannot lazily continue a paragraph: heading, fence, quote or HTML
 * comment (CommonMark HTML block type 2).
 */
const INTERRUPTS_PARAGRAPH_RE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|```|~~~|>|<!--)/;

/**
 * Entry in the `opaque` set for an indented code line: unlike a literal body
 * line (stored as `k`) it is not skipped, only its list marker is ignored.
 */
const codeLineMark = (k: number): number => ~k;

/**
 * Second entry, next to `codeLineMark`, for a marker that only continues a
 * paragraph: `listItemColumnAt` must not take it as the head of its own line
 * either (#841).
 */
const lazyMarkerMark = (k: number): number => ~k - 0.5;

/**
 * Entry in the `opaque` set for a line that ended a list item by leaving its
 * HTML block or comment: it is no lazy continuation, so the item is closed for
 * later lines even without a blank line before it (#837).
 */
const itemEndMark = (k: number): number => k + 0.5;

/**
 * Content column of the list item enclosing a line indented `indent` columns,
 * or 0 when no item encloses it. The line has to reach that column. The search
 * passes over the item's lazy and indented continuation lines (#710); a line
 * after a blank line, or one that interrupts a paragraph, keeps an item open
 * only when indented to the content column. With `depth`, columns are measured
 * after the `>` markers and the search stops where the quote ends. Lines in
 * `opaque` are literal text (code or HTML block bodies), so a list marker there
 * opens no item.
 */
function enclosingListColumn(
	lines: readonly string[],
	index: number,
	indent: number,
	depth = 0,
	opaque?: ReadonlySet<number>,
): number {
	// Remove only the current depth: a deeper quote keeps its `>`, so a list
	// inside it is not taken as an item of this quote (#842).
	const textAt = (k: number): string => {
		const line = lines[k] ?? "";
		return depth > 0
			? textAfterQuotes(line, Math.min(depth, quoteDepth(line)))
			: line;
	};
	// An enclosing item's marker is indented less than `limit`; its content
	// column is at most `maxColumn`, and never below 2 (`- `).
	let limit = indent;
	let maxColumn = indent;
	for (let k = index - 1; k >= 0 && limit > 0 && maxColumn >= 2; k--) {
		// Inside a blockquote the search stops where the quote ends.
		if (depth > 0 && quoteDepth(lines[k] ?? "") < depth) return 0;
		const line = textAt(k);
		const endsItem = opaque?.has(itemEndMark(k)) ?? false;
		// `trim()` also empties a U+3000 line, which may have ended an item.
		if ((line.trim() === "" && !endsItem) || opaque?.has(k)) continue;
		const width = leadingColumns(line);
		// Too deep to be an enclosing marker or to lower `maxColumn`.
		if (width >= limit && width >= maxColumn) continue;
		// A marker on an indented code line is code text (#794), so that line
		// counts as ordinary text below.
		if (
			LIST_MARKER_RE.test(line) &&
			!THEMATIC_BREAK_RE.test(line) &&
			!opaque?.has(codeLineMark(k))
		) {
			if (width >= limit) continue;
			// `- - item`: the innermost item's content column counts (#525). A bare
			// marker (`-` alone): content starts one column after it.
			const column = listContentColumn(line) ?? textColumns(line.trimEnd()) + 1;
			if (column <= maxColumn) return column;
			// The inner item has ended; one outside it on this line may not have.
			const outer = outerItemColumn(line, maxColumn);
			if (outer > 0) return outer;
			limit = width;
		} else if (
			endsItem ||
			(k > 0 && BLANK_LINE_RE.test(textAt(k - 1))) ||
			INTERRUPTS_PARAGRAPH_RE.test(line) ||
			THEMATIC_BREAK_RE.test(line)
		) {
			maxColumn = Math.min(maxColumn, width);
		}
	}
	return 0;
}

/** Whether the unquoted line at `index` is an indented code block line (4+ columns past its container). */
function isUnquotedIndentedCode(
	lines: readonly string[],
	index: number,
	opaque?: ReadonlySet<number>,
): boolean {
	const indent = leadingColumns(lines[index] ?? "");
	if (indent < 4) return false;
	// Inside a list item the indent is counted from the item's content column (#519).
	// Literal HTML / code bodies are not list markers (#716).
	const column = enclosingListColumn(lines, index, indent, 0, opaque);
	return column === 0 || indent - column >= 4;
}

/**
 * Whether the `>` opening the line at `index` is code text: indented 4+ columns
 * past any enclosing list item (#704).
 */
function isQuoteMarkerInCode(
	lines: readonly string[],
	index: number,
	opaque?: ReadonlySet<number>,
): boolean {
	const indent = leadingColumns(lines[index] ?? "");
	if (indent < 4) return false;
	let limit = indent;
	// A thematic break ends the items whose content column is past it (#815).
	let ceiling = Number.POSITIVE_INFINITY;
	for (let k = index - 1; k >= 0 && limit > 0; k--) {
		const line = lines[k] ?? "";
		if (line.trim() === "" || opaque?.has(k)) continue;
		// `- - -` is a thematic break, not a list item.
		const isBreak = THEMATIC_BREAK_RE.test(line);
		if (isBreak) ceiling = Math.min(ceiling, leadingColumns(line));
		if (leadingColumns(line) >= limit) continue;
		if (
			!isBreak &&
			LIST_MARKER_RE.test(line) &&
			!opaque?.has(codeLineMark(k))
		) {
			const inner = listContentColumn(line) ?? textColumns(line.trimEnd()) + 1;
			// `- - item`: the outer item may survive a break that ends the inner one.
			const head = LIST_ITEM_HEAD_RE.exec(line)?.[0];
			const column =
				inner <= ceiling || head === undefined ? inner : textColumns(head);
			if (column <= ceiling) return indent - column >= 4;
		}
		limit = leadingColumns(line);
	}
	return true;
}

/**
 * For a quoted line without a list marker, the content column (measured after
 * the `>` markers) of the enclosing quoted list item, or 0 when no item
 * encloses it. The column is the item's body start, not the line's own indent
 * (#539).
 */
function quotedContinuationIndent(
	lines: readonly string[],
	openLine: number,
	depth: number,
	opaque?: ReadonlySet<number>,
): number {
	const indent = leadingColumns(textAfterQuotes(lines[openLine] ?? ""));
	return enclosingListColumn(lines, openLine, indent, depth, opaque);
}

/** Whether a quoted line is an indented code line (4+ columns past its quoted list item, #489 / #539). */
function isQuotedIndentedCode(
	lines: readonly string[],
	index: number,
	depth: number,
	opaque?: ReadonlySet<number>,
): boolean {
	const indent = leadingColumns(textAfterQuotes(lines[index] ?? ""));
	if (indent < 4) return false;
	const column = quotedContinuationIndent(lines, index, depth, opaque);
	return column === 0 || indent - column >= 4;
}

/** The quote and list markers opening a line, with the whitespace around them. */
const CONTAINER_HEAD_RE =
	/^[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))[ \t]*)*/;

/**
 * Whether the text after any `>` on the line at `index` is indented 4+ columns
 * past the one optional space, which makes it indented code (#711). Containers
 * are checked outermost first. Such indent can still be the continuation of a
 * quoted list item, unless that quote was opened after a list marker on this
 * line and so has no earlier content.
 */
function hasCodeIndentAfterQuote(
	lines: readonly string[],
	index: number,
	opaque?: ReadonlySet<number>,
): boolean {
	const line = lines[index] ?? "";
	const head = CONTAINER_HEAD_RE.exec(line)?.[0] ?? "";
	let depth = 0;
	let afterList = false;
	for (const m of head.matchAll(/>|[^ \t>]+/g)) {
		if (m[0] !== ">") {
			afterList = true;
			continue;
		}
		depth++;
		const end = m.index + 1;
		const gap = /^[ \t]*/.exec(line.slice(end))?.[0] ?? "";
		const indent =
			textColumns(line.slice(0, end + gap.length)) -
			textColumns(line.slice(0, end)) -
			1;
		if (indent < 4) continue;
		if (afterList) return true;
		const column = enclosingListColumn(lines, index, indent, depth, opaque);
		if (column === 0 || indent - column >= 4) return true;
	}
	return false;
}

/**
 * Parses the line at `index` as a fence *opener*. An unquoted line indented 4+
 * columns outside any list item is an indented code block (CommonMark), so a
 * fence marker there is literal text, not a fence.
 */
function parseOpenFence(
	lines: readonly string[],
	index: number,
	opaque?: ReadonlySet<number>,
): Fence | null {
	const line = lines[index] ?? "";
	const open = parseFence(line);
	if (!open) return null;
	// `-     ~~~`: the item starts with indented code, not a fence (#596).
	if (listCodeHead(line, true) !== null) return null;
	// `- >     ~~~` / `>     > ~~~`: code starts at an outer container (#711).
	if (hasCodeIndentAfterQuote(lines, index, opaque)) return null;
	const depth = quoteDepth(line);
	if (depth === 0 && isUnquotedIndentedCode(lines, index, opaque)) {
		return null;
	}
	// `    > ~~~`: indented that far, the `>` itself is code text (#704).
	if (depth > 0 && isQuoteMarkerInCode(lines, index, opaque)) {
		return null;
	}
	// Inside a blockquote, the container is removed first: the text after the
	// `>` markers (and one optional space) indented 4+ columns outside a quoted
	// list item is an indented code block too (#489).
	if (depth > 0 && isQuotedIndentedCode(lines, index, depth, opaque)) {
		return null;
	}
	return open;
}

/** A blockquote, or a list item whose content starts `width` columns in. */
type Container = { quote: true } | { quote: false; width: number };

/** Replaces tabs with the spaces they cover (tab stops of 4, as `textColumns`). */
function expandTabs(line: string): string {
	let out = "";
	for (const ch of line) {
		out += ch === "\t" ? " ".repeat(4 - (out.length % 4)) : ch;
	}
	return out;
}

const CONTAINER_QUOTE_RE = /^ {0,3}> ?/;
const CONTAINER_LIST_RE = /^ *(?:[-*+]|\d{1,9}[.)]) +/;

/** The containers opened on a fence's open line, outermost first. */
function openContainers(line: string): Container[] {
	const containers: Container[] = [];
	let rest = expandTabs(line);
	for (;;) {
		const quote = CONTAINER_QUOTE_RE.exec(rest)?.[0];
		const head = quote ?? CONTAINER_LIST_RE.exec(rest)?.[0];
		if (head === undefined) return containers;
		containers.push(
			quote === undefined
				? { quote: false, width: head.length }
				: { quote: true },
		);
		rest = rest.slice(head.length);
	}
}

/**
 * The text of `line` inside all `containers`, or null when the line leaves one.
 * A blank line stays in a list item but not in a blockquote.
 */
function insideContainers(
	line: string,
	containers: readonly Container[],
): string | null {
	let rest = expandTabs(line);
	for (const container of containers) {
		if (container.quote) {
			const quote = CONTAINER_QUOTE_RE.exec(rest)?.[0];
			if (quote === undefined) return null;
			rest = rest.slice(quote.length);
		} else if (!BLANK_LINE_RE.test(rest)) {
			if (leadingColumns(rest) < container.width) return null;
			rest = rest.slice(container.width);
		}
	}
	return rest;
}

/**
 * `findClose` for alternating quotes and lists: every line is matched against
 * each container in turn (#706).
 */
function findAlternatingClose(
	lines: readonly string[],
	openLine: number,
	open: Fence,
): { closeLine: number; end: number } {
	const containers = openContainers(lines[openLine] ?? "");
	for (let j = openLine + 1; j < lines.length; j++) {
		const text = insideContainers(lines[j] ?? "", containers);
		if (text === null) return { closeLine: -1, end: j };
		const candidate = parseFence(text);
		if (
			candidate?.bare &&
			candidate.char === open.char &&
			candidate.length >= open.length &&
			/^ {0,3}[`~]/.test(text)
		) {
			return { closeLine: j, end: j + 1 };
		}
	}
	return { closeLine: -1, end: lines.length };
}

/**
 * Scans forward from the open fence at `openLine` for its close fence.
 *
 * `end` is the exclusive end of the block's extent. A fence inside a blockquote
 * cannot outlive it: the first line with fewer `>` markers leaves the container
 * and terminates the block even without a close fence (CommonMark). Without
 * this, an unclosed quoted fence would swallow every later block. An indented
 * fence (assumed to be list content) likewise ends at the first non-blank line
 * indented less than it; top-level fences run to the document end.
 */
function findClose(
	lines: readonly string[],
	openLine: number,
	open: Fence,
	opaque?: ReadonlySet<number>,
): { closeLine: number; end: number } {
	if (open.alternating) return findAlternatingClose(lines, openLine, open);
	const depth = quoteDepth(lines[openLine] ?? "");
	// An unquoted fence indented 2+ columns is taken to sit in a list item
	// (`- ` / `1. ` content): the first non-blank line indented less than the
	// fence leaves the item. 1 column cannot be list content, so it is exempt.
	// A top-level paragraph may also be indented 2-3 columns, so this only
	// applies when a list item actually encloses the fence.
	const fenceIndent = splitPrefix(open.prefix).indent;
	// `- > ~~~js`: the fence sits in a quote opened on the item line. The first
	// line with fewer `>` markers than the fence's prefix leaves the quote (#520).
	const prefixQuotes = splitPrefix(open.prefix).quotes.length;
	const inList =
		depth === 0 &&
		!open.quoteAfterList &&
		(open.listMarker ||
			enclosingListColumn(lines, openLine, fenceIndent, 0, opaque) > 0);
	// A fence with no marker of its own may be indented past the item's content
	// column (`- item` / `    ~~~tdsl` / `  body`, #525); the item bounds the
	// block at its content column, not at the fence's extra indent.
	const itemColumn =
		inList && !open.listMarker
			? enclosingListColumn(lines, openLine, fenceIndent, 0, opaque)
			: 0;
	const listIndent = inList
		? itemColumn >= 2
			? Math.min(itemColumn, fenceIndent)
			: fenceIndent
		: 0;
	const topLevel =
		depth === 0 && !inList && !open.quoteAfterList && fenceIndent <= 3;
	// A quoted fence opened on a list item line (`> - ~~~js`) is bounded by the
	// item as well: measured on the text after the `>` markers, the first
	// non-blank line indented less than the item's content column leaves it.
	// A fence on a continuation line of a quoted list item (`>   ~~~js` under
	// `> - item`) has no marker of its own; the enclosing item bounds it the same
	// way, at the fence's own indent.
	let quotedListIndent = 0;
	if (depth > 0) {
		quotedListIndent = open.listMarker
			? textColumns(
					NESTED_LIST_HEAD_RE.exec(
						textAfterQuotes(lines[openLine] ?? ""),
					)?.[0] ?? "",
				)
			: quotedContinuationIndent(lines, openLine, depth, opaque);
		// The item bounds the block at its content column, not at the fence's
		// extra indent (#539); a nested head wider than the fence is capped.
		if (!open.listMarker && quotedListIndent > 0) {
			quotedListIndent = Math.min(
				quotedListIndent,
				leadingColumns(textAfterQuotes(lines[openLine] ?? "")),
			);
		}
	}
	// Content column inside the quote holding the fence, or null when unquoted.
	// With a quote opened after a list marker (`- > ~~~`), only a list nested in
	// that innermost quote (`- > - ~~~`) shifts it.
	let quotedColumn: number | null = depth > 0 ? quotedListIndent : null;
	// Markers to remove before measuring a line against that nested list.
	let innerQuoteDepth = 0;
	if (open.quoteAfterList) {
		const rest = stripQuotes(lines[openLine] ?? "").replace(
			NESTED_LIST_HEAD_RE,
			"",
		);
		innerQuoteDepth = depth + quoteDepth(rest);
		quotedColumn = textColumns(
			NESTED_LIST_HEAD_RE.exec(stripQuotes(rest))?.[0] ?? "",
		);
	}
	// `- > ~~~` at the top level: the quote lives in the list item, so a line
	// short of the item's content column leaves both, even if it is quoted (#606).
	const quoteItemColumn =
		depth === 0 && open.quoteAfterList
			? textColumns(NESTED_LIST_HEAD_RE.exec(lines[openLine] ?? "")?.[0] ?? "")
			: 0;
	for (let j = openLine + 1; j < lines.length; j++) {
		const line = lines[j] ?? "";
		if (leadingColumns(line) < quoteItemColumn) {
			return { closeLine: -1, end: j };
		}
		if (depth > 0 && quoteDepth(line) < depth) {
			return { closeLine: -1, end: j };
		}
		if (open.quoteAfterList && quoteDepth(line) < prefixQuotes) {
			return { closeLine: -1, end: j };
		}
		// Only the outer quotes are removed: a `>` after the item's indent is an
		// inner quote (`> - > ~~~`), not part of the container (#656).
		if (quotedListIndent >= 2) {
			const inItem = textAfterQuotes(line, depth);
			if (
				!BLANK_LINE_RE.test(inItem) &&
				leadingColumns(inItem) < quotedListIndent
			) {
				return { closeLine: -1, end: j };
			}
		}
		// A list nested in the inner quote (`- > - ~~~`) bounds the block on every
		// non-blank line, not only on the close fence (#660).
		if (
			open.quoteAfterList &&
			quotedColumn !== null &&
			quotedColumn >= 2 &&
			!BLANK_LINE_RE.test(stripQuoteDepth(line, innerQuoteDepth)) &&
			columnsAfterQuotes(line, innerQuoteDepth) < quotedColumn
		) {
			return { closeLine: -1, end: j };
		}
		// The list boundary is checked before the close fence: a marker outside
		// the item cannot close a fence inside it.
		if (
			listIndent >= 2 &&
			!BLANK_LINE_RE.test(line) &&
			leadingColumns(line) < listIndent
		) {
			return { closeLine: -1, end: j };
		}
		const candidate = parseFence(line);
		if (
			candidate &&
			closes(
				open,
				candidate,
				topLevel,
				listIndent,
				quotedColumn === null
					? undefined
					: {
							indent: leadingColumns(textAfterQuotes(line)),
							column: quotedColumn,
						},
			)
		) {
			return { closeLine: j, end: j + 1 };
		}
	}
	return { closeLine: -1, end: lines.length };
}

/** The info string names this block as tdsl (extra info after it is ignored). */
function isTdsl(fence: Fence): boolean {
	return (
		fence.info === "tdsl" ||
		fence.info.startsWith("tdsl ") ||
		fence.info.startsWith("tdsl\t")
	);
}

/**
 * Finds the `tdsl` fenced code block body that contains `cursorLine`.
 *
 * Blocks are scanned forward from the top of the document rather than backwards
 * from the cursor: a fence line inside an already-open block is body text, not
 * a new block. Searching backwards would mistake the inner ` ```tdsl ` line of
 * a ` ````tdsl ` block for the opening fence and reformat the wrong range.
 *
 * The cursor must be on a body line, not on either fence marker. This prevents
 * the format command from accidentally reformatting a previous block when the
 * cursor is in normal markdown after that block.
 */
export function findTdslFenceAtCursor(
	lines: readonly string[],
	cursorLine: number,
): TdslFenceResult {
	for (const { openLine: i, open, closeLine, end } of scanFences(lines)) {
		// Only the body lines of a tdsl block count — neither the fence markers
		// themselves nor another language's block do.
		const cursorInBody =
			cursorLine > i &&
			(closeLine === -1 ? cursorLine < end : cursorLine < closeLine);
		if (isTdsl(open) && cursorInBody) {
			return closeLine === -1
				? { status: "missing-close" }
				: {
						status: "found",
						range: { openLine: i, closeLine, prefix: open.prefix },
					};
		}
	}

	return { status: "not-in-block" };
}

/**
 * Whether text inserted at (`cursorLine`, `ch`) would land inside an existing
 * code block, where a new fence would break it: a fenced block of any language
 * (#575) or an indented block (#582). Column 0 of the first line and the end of
 * the last line are outside the block; an unclosed fence covers its whole
 * extent.
 */
export function isInsideCodeBlock(
	lines: readonly string[],
	cursorLine: number,
	ch: number,
): boolean {
	const indented = new Set<number>();
	for (const { openLine, closeLine, end } of scanFences(lines, (i) =>
		indented.add(i),
	)) {
		if (cursorLine < openLine || cursorLine >= end) continue;
		if (cursorLine === openLine) return ch > 0;
		if (cursorLine === closeLine) return ch < (lines[cursorLine] ?? "").length;
		return true;
	}
	return isInsideIndentedCode(lines, indented, cursorLine, ch);
}

/**
 * Number of blockquotes the line at `index` sits in, including quotes opened
 * after a list marker (`- > `). A `>` indented far enough to be code text does
 * not count.
 */
function containerQuoteDepth(lines: readonly string[], index: number): number {
	const line = lines[index] ?? "";
	const head = CONTAINER_HEAD_RE.exec(line)?.[0] ?? "";
	let depth = 0;
	for (const m of head.matchAll(/>/g)) {
		if (depth === 0) {
			// Leading `>`: list-aware check of its own indent (#704).
			if (
				/^[ \t]*$/.test(line.slice(0, m.index)) &&
				isQuoteMarkerInCode(lines, index)
			) {
				break;
			}
		} else {
			const before = head.slice(0, m.index);
			const end = before.lastIndexOf(">") + 1;
			const gap = before.slice(end);
			// 4+ columns past the previous `>` and its optional space is code.
			if (
				/^[ \t]*$/.test(gap) &&
				textColumns(before) - textColumns(before.slice(0, end)) - 1 >= 4
			) {
				break;
			}
		}
		depth++;
	}
	return depth;
}

/** `indented` holds the non-blank indented code lines found by `scanFences`. */
function isInsideIndentedCode(
	lines: readonly string[],
	indented: ReadonlySet<number>,
	cursorLine: number,
	ch: number,
): boolean {
	// Whether the nearest non-blank line in direction `step` is indented code in
	// the same quote; a change of quote depth on the way ends the block (#765).
	const depth = containerQuoteDepth(lines, cursorLine);
	const continues = (step: 1 | -1): boolean => {
		let k = cursorLine + step;
		while (k >= 0 && k < lines.length) {
			if (containerQuoteDepth(lines, k) !== depth) return false;
			if (!BLANK_LINE_RE.test(stripQuotes(lines[k] ?? ""))) break;
			k += step;
		}
		return indented.has(k);
	};
	if (!indented.has(cursorLine)) {
		// A blank line between two code lines belongs to the block.
		const blank = BLANK_LINE_RE.test(stripQuotes(lines[cursorLine] ?? ""));
		return blank && continues(-1) && continues(1);
	}
	if (ch === 0) return continues(-1);
	if (ch === (lines[cursorLine] ?? "").length) return continues(1);
	return true;
}

/** An ATX heading line; unlike a paragraph, indented code may directly follow it. */
const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;

/** A `%%` comment opening a line, possibly behind list markers. */
const OBSIDIAN_COMMENT_LINE_RE = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*%%/;

/** Whether `text` is the delimiter row of a GFM table (`| - | :-: |`). */
function isTableDelimiter(text: string): boolean {
	if (!text.includes("|")) return false;
	const cells = text.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
	return cells.every((cell) => /^[ \t]*:?-+:?[ \t]*$/.test(cell));
}

/**
 * Whether `line` only continues the open paragraph although it looks like a list
 * item: its marker is indented 4+ columns past the paragraph's container, or it
 * is an ordered marker other than 1 that is not a sibling of the paragraph's
 * item (CommonMark: such a list cannot interrupt a paragraph). A `#` behind it
 * is then plain text, not a heading. A deeper quote starts a new block.
 */
function isLazyListLine(
	line: string,
	depth: number,
	listColumn: number,
): boolean {
	if (quoteDepth(line) > depth) return false;
	const text = stripQuotes(line);
	const indent = leadingColumns(text);
	if (indent >= listColumn + 4) return true;
	const start = /^[ \t]*(\d{1,9})[.)][ \t]/.exec(text)?.[1];
	return (
		start !== undefined &&
		Number(start) !== 1 &&
		(listColumn === 0 || indent >= listColumn)
	);
}

/**
 * Whether the `>` on `line` is indented 4+ columns past the container of the
 * paragraph line `previous`, so it is paragraph text rather than a quote marker.
 */
function isLiteralQuote(
	line: string,
	previous: string,
	listColumn: number,
): boolean {
	const container =
		quoteDepth(previous) > 0 ? leadingColumns(previous) : listColumn;
	return quoteDepth(line) > 0 && leadingColumns(line) >= container + 4;
}

/**
 * Quote depth and inner list column of a paragraph opened by a quote on a list
 * item line (`- > text`), or null for any other line.
 */
function quoteInItem(line: string): { depth: number; column: number } | null {
	const head = NESTED_LIST_HEAD_RE.exec(stripQuotes(line))?.[0];
	const rest = head === undefined ? "" : stripQuotes(line).slice(head.length);
	if (!rest.startsWith(">")) return null;
	return {
		depth: quoteDepth(line) + quoteDepth(rest),
		column: listContentColumn(stripQuotes(rest)) ?? 0,
	};
}

/**
 * Whether `line` starts a list item that ends the open paragraph (#775). An
 * empty item cannot interrupt a paragraph unless it sits outside the
 * paragraph's own item.
 */
function startsListItem(
	line: string,
	depth: number,
	listColumn: number,
): boolean {
	const text = stripQuotes(line);
	if (!LIST_MARKER_RE.test(text) || isLazyListLine(line, depth, listColumn)) {
		return false;
	}
	const head = LIST_ITEM_HEAD_RE.exec(text)?.[0];
	return (
		leadingColumns(text) < listColumn ||
		(head !== undefined && !BLANK_LINE_RE.test(text.slice(head.length)))
	);
}

interface ScannedFence {
	openLine: number;
	open: Fence;
	closeLine: number;
	end: number;
}

interface InlineState {
	/** Inside an HTML comment (`<!--` seen, `-->` not yet). */
	comment: boolean;
	/** Length of an inline code span's opening backtick run still unclosed, or 0. */
	span: number;
	/** Inside an Obsidian `%% ... %%` comment (multi-line, #526). */
	obsidian: boolean;
}

/** Index of the first backtick run of exactly `n` backticks at or after `from`, or -1. */
function findBacktickRun(line: string, n: number, from: number): number {
	let i = from;
	while (i < line.length) {
		if (line[i] !== "`") {
			i++;
			continue;
		}
		let j = i;
		while (line[j] === "`") j++;
		if (j - i === n) return i;
		i = j;
	}
	return -1;
}

/**
 * Updates the inline state across one non-fence line. A comment opens at
 * `<!--` and closes at the next `-->`, possibly on a later line. `<!--` does
 * not open a comment inside an inline code span (which may span lines within a
 * paragraph, #442) or when escaped with a backslash.
 *
 * Obsidian `%%` comments are tracked in the same pass, so whichever opens first
 * wins: `%%` inside an HTML comment or code span is literal (#526), and so is
 * `<!--` inside a `%%` comment (#676).
 */
function advanceInlineState(
	line: string,
	state: InlineState,
	laterCloser: (n: number) => boolean = () => true,
): InlineState {
	let { comment, span, obsidian } = state;
	let i = 0;
	while (i < line.length) {
		if (obsidian) {
			const close = line.indexOf("%%", i);
			if (close === -1) break;
			i = close + 2;
			obsidian = false;
		} else if (comment) {
			const close = line.indexOf("-->", i);
			if (close === -1) break;
			i = close + 3;
			comment = false;
		} else if (span > 0) {
			const close = findBacktickRun(line, span, i);
			if (close === -1) break;
			i = close + span;
			span = 0;
		} else if (line[i] === "\\") {
			// `\%%` still toggles an Obsidian comment, so keep its first `%`.
			i += line[i + 1] === "%" ? 1 : 2;
		} else if (line[i] === "`") {
			let j = i;
			while (line[j] === "`") j++;
			const n = j - i;
			const close = findBacktickRun(line, n, j);
			if (close === -1) {
				// Possibly closed on a later line of the same paragraph. Without a
				// matching run there, the backticks are literal text (CommonMark)
				// and must not hide a following `<!--` (#510).
				if (laterCloser(n)) {
					span = n;
					i = line.length;
				} else {
					i = j;
				}
			} else {
				i = close + n;
			}
		} else if (line.startsWith("<!--", i)) {
			comment = true;
			i += 4;
		} else if (line.startsWith("%%", i)) {
			obsidian = true;
			i += 2;
		} else {
			i++;
		}
	}
	return { comment, span, obsidian };
}

/**
 * CommonMark HTML block type 1: a line starting (0-3 spaces of indent) with
 * `<pre`, `<script`, `<style` or `<textarea` runs until a line containing the
 * matching closing tag. Its content is raw HTML, so a fence marker inside is
 * literal text, not a code block (#441). Returns the tag name, or null.
 */
const RAW_HTML_OPEN_RE = /^ {0,3}<(pre|script|style|textarea)(?=[\s>]|$)/i;

/**
 * CommonMark HTML block types 3 and 5: a line starting (0-3 spaces of indent)
 * with `<?` (processing instruction) or `<![CDATA[` runs until a line containing
 * `?>` / `]]>`. Their content is raw too (#468).
 */
const PROCESSING_INSTRUCTION_OPEN_RE = /^ {0,3}<\?/;
const CDATA_OPEN_RE = /^ {0,3}<!\[CDATA\[/;

/**
 * CommonMark HTML block type 4: a line starting (0-3 spaces of indent) with
 * `<!` and an ASCII letter (`<!DOCTYPE`, ...) runs until a line containing `>`
 * (#495).
 */
const DECLARATION_OPEN_RE = /^ {0,3}<![A-Za-z]/;

/**
 * Returns the end marker (lowercase) that terminates the raw HTML block the
 * line opens, or null when the line does not open one.
 */
function rawHtmlBlockCloser(text: string): string | null {
	const m = RAW_HTML_OPEN_RE.exec(text);
	if (m?.[1]) return `</${m[1].toLowerCase()}>`;
	if (PROCESSING_INSTRUCTION_OPEN_RE.test(text)) return "?>";
	if (CDATA_OPEN_RE.test(text)) return "]]>";
	if (DECLARATION_OPEN_RE.test(text)) return ">";
	return null;
}

/**
 * Length of the list markers opening `text`, including nested ones (`- - `,
 * #675). Stops before a thematic break (`- * * *`) and before a nested marker
 * followed by 5+ spaces, which starts indented code (#596). The first marker is
 * always counted.
 */
function htmlListHeadLength(text: string): number {
	let length = 0;
	for (;;) {
		const rest = text.slice(length);
		const head = LIST_ITEM_HEAD_RE.exec(rest)?.[0];
		if (head === undefined) return length;
		if (length > 0 && THEMATIC_BREAK_RE.test(rest)) return length;
		const gap =
			textColumns(text.slice(0, length + head.length)) -
			textColumns(text.slice(0, length) + head.trimEnd());
		if (gap > 4) return length || head.length;
		length += head.length;
	}
}

/**
 * The text of line `index` with its container removed, for HTML block start
 * detection: blockquote markers (`> <pre>`, #453) and an unquoted list item's
 * markers (`- <pre>`, `- - <pre>`) or continuation indent (`    <pre>` under
 * `1. item`, #498). `listColumn` is the innermost item's content column (0
 * outside a list item).
 *
 * `depth` is the quote depth the block lives in. `listQuoteDepth` is set when a
 * quote opens behind the list marker (`- > <pre>`, #682): the item then encloses
 * that quote, and `listColumn` is measured after `listQuoteDepth` markers
 * instead of after all of them. A list opened inside that quote (`- > - <pre>`)
 * bounds the block too: `quotedColumn` is its content column, measured after all
 * `depth` markers (0 without one, #817).
 */
function htmlBlockText(
	lines: readonly string[],
	index: number,
	opaque: ReadonlySet<number>,
): {
	text: string;
	listColumn: number;
	depth: number;
	listQuoteDepth: number | null;
	quotedColumn: number;
} {
	const line = lines[index] ?? "";
	const depth = quoteDepth(line);
	// Resolve the list inside the blockquote (`> - <pre>`, #500).
	const text = textAfterQuotes(line);
	const headLength = htmlListHeadLength(text);
	if (headLength > 0) {
		const rest = text.slice(headLength);
		const inner = quoteDepth(rest);
		const quoted = stripQuotes(rest);
		// A list opened inside that quote (`- > - <pre>`, #718) heads the text too.
		const quotedHead = inner > 0 ? htmlListHeadLength(quoted) : 0;
		return {
			text: quoted.slice(quotedHead),
			listColumn: textColumns(text.slice(0, headLength)),
			depth: depth + inner,
			listQuoteDepth: inner > 0 ? depth : null,
			quotedColumn: textColumns(quoted.slice(0, quotedHead)),
		};
	}
	const indent = leadingColumns(text);
	// A content column is at least 2 (`- `). The backward search is quadratic on
	// long items, so it runs only for lines where the result matters: HTML or a
	// comment opener, and from 4 columns also a heading or thematic break.
	if (
		(indent >= 2 && text.trimStart().startsWith("<")) ||
		(indent >= 4 && (text.includes("<") || /^[ \t]*[#*_-]/.test(text)))
	) {
		const column = enclosingListColumn(lines, index, indent, depth, opaque);
		// Under 4 columns, a line short of the content column is outside the item
		// (#681).
		if (
			column > 0 &&
			indent - column <= 3 &&
			(indent >= 4 || indent >= column)
		) {
			return {
				text: text.trimStart(),
				listColumn: column,
				depth,
				listQuoteDepth: null,
				quotedColumn: 0,
			};
		}
	}
	return {
		text,
		listColumn: 0,
		depth,
		listQuoteDepth: null,
		quotedColumn: 0,
	};
}

/**
 * Whether a non-blank line inside all `depth` quote markers is short of the
 * quoted child list's content column (#817).
 */
function leavesQuotedList(
	line: string,
	depth: number,
	column: number,
): boolean {
	return (
		column >= 2 &&
		!BLANK_LINE_RE.test(stripQuoteDepth(line, depth)) &&
		columnsAfterQuotes(line, depth) < column
	);
}

/** Indent of `line` as measured against the list item holding an HTML block. */
function htmlItemIndent(line: string, listQuoteDepth: number | null): number {
	return leadingColumns(textAfterQuotes(line, listQuoteDepth ?? undefined));
}

function closesRawHtml(line: string, closer: string): boolean {
	return line.toLowerCase().includes(closer);
}

/**
 * CommonMark HTML block type 6: a line starting (0-3 spaces of indent) with an
 * opening or closing block-level tag (`<div>`, `</section>`, `<table`, ...)
 * runs until the next blank line. A fence marker inside is literal text (#466).
 */
const BLOCK_HTML_TAGS =
	"address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
const BLOCK_HTML_OPEN_RE = new RegExp(
	`^ {0,3}</?(?:${BLOCK_HTML_TAGS})(?=[\\s>]|/>|$)`,
	"i",
);

function startsBlockHtml(line: string): boolean {
	return BLOCK_HTML_OPEN_RE.test(stripQuotes(line));
}

/**
 * Whether `text` opens an HTML block that ends an open paragraph (CommonMark
 * types 1 and 3-6; a lone tag, type 7, cannot). Type 2 (`<!--`) is left out: a
 * line-start comment inside a code span is kept literal (#442).
 */
function interruptsAsHtmlBlock(text: string): boolean {
	return rawHtmlBlockCloser(text) !== null || startsBlockHtml(text);
}

/**
 * CommonMark HTML block type 7: a line holding only a complete opening or
 * closing tag (any name except the type 1 raw tags) followed by whitespace
 * runs until the next blank line. Unlike type 6 it cannot interrupt a
 * paragraph, so the caller must only test it at a block start (#493).
 */
const TAG_NAME =
	"(?!(?:pre|script|style|textarea)(?:[\\s>/]|$))[A-Za-z][A-Za-z0-9-]*";
const TAG_ATTR = `\\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\\s*=\\s*(?:[^\\s"'=<>\`]+|'[^']*'|"[^"]*"))?`;
const LONE_TAG_RE = new RegExp(
	`^ {0,3}(?:<${TAG_NAME}(?:${TAG_ATTR})*\\s*/?>|</${TAG_NAME}\\s*>)\\s*$`,
	"i",
);

function startsLoneTagHtml(line: string): boolean {
	return LONE_TAG_RE.test(stripQuotes(line));
}

/**
 * Number of leading lines taken by a YAML frontmatter block (0 when absent).
 * Frontmatter opens with a `---` first line and closes at the next `---` or
 * `...` line; without a closer it is not frontmatter. Its content is metadata,
 * so a fence marker inside is literal text, not a code block (#472).
 */
function frontmatterEnd(lines: readonly string[]): number {
	if ((lines[0] ?? "").trimEnd() !== "---") return 0;
	for (let i = 1; i < lines.length; i++) {
		const text = (lines[i] ?? "").trimEnd();
		if (text === "---" || text === "...") return i + 1;
	}
	return 0;
}

const THEMATIC_BREAK_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const SETEXT_UNDERLINE_RE = /^ {0,3}(?:=+|-+)[ \t]*$/;
/**
 * Whether indented code may start on line `index` although no blank line
 * precedes it: after a blank quoted line, a heading, a thematic break, or when
 * the line opens a new blockquote (#582).
 */
function startsAfterBlock(lines: readonly string[], index: number): boolean {
	if (index === 0) return false;
	const raw = lines[index - 1] ?? "";
	if (quoteDepth(lines[index] ?? "") > quoteDepth(raw)) return true;
	const previous = stripQuotes(raw);
	if (BLANK_LINE_RE.test(previous)) return true;
	if (ATX_HEADING_RE.test(previous) || THEMATIC_BREAK_RE.test(previous)) {
		return true;
	}
	// A setext underline needs heading text above it.
	return (
		SETEXT_UNDERLINE_RE.test(previous) &&
		!BLANK_LINE_RE.test(stripQuotes(lines[index - 2] ?? ""))
	);
}

/**
 * Whether inserting a block at (`line`, `ch`) would land in the YAML
 * frontmatter and corrupt it (#589). The end of the closing line is outside:
 * the inserted block starts on a new line there.
 */
export function isInsideFrontmatter(
	lines: readonly string[],
	line: number,
	ch: number,
): boolean {
	const end = frontmatterEnd(lines);
	if (line >= end) return false;
	return line < end - 1 || ch < (lines[line] ?? "").trimEnd().length;
}

/**
 * Content column of the unquoted list item that text at (`line`, `ch`) belongs
 * to, on its marker line or an indented continuation line, or 0 outside one. A
 * block inserted there must be indented this far to stay in the item (#607).
 */
function listItemColumnAt(
	lines: readonly string[],
	line: number,
	ch: number,
): number {
	const text = lines[line] ?? "";
	if (quoteDepth(text) > 0 || THEMATIC_BREAK_RE.test(text)) return 0;
	// Markers hidden in comments or literal bodies open no item (#795).
	const opaque = new Set<number>();
	for (const _ of scanFences(lines, undefined, opaque)) {
		// Drained only to fill `opaque`.
	}
	const head = NESTED_LIST_HEAD_RE.exec(text)?.[0];
	if (head !== undefined && !opaque.has(lazyMarkerMark(line))) {
		return ch >= head.length ? (listContentColumn(text) ?? 0) : 0;
	}
	const indent = leadingColumns(text);
	const column = enclosingListColumn(lines, line, indent, 0, opaque);
	return column > 0 &&
		indent >= column &&
		textColumns(text.slice(0, ch)) >= column
		? column
		: 0;
}

/**
 * Continuation prefix of the containers (blockquotes and list items) that text
 * at (`line`, `ch`) belongs to. A block inserted there must repeat it on every
 * line to stay in the same container (#607, #618, #652). `""` at the top level
 * and before the last `>` marker of a quote that is not in a list item.
 */
export function containerPrefixAt(
	lines: readonly string[],
	line: number,
	ch: number,
): string {
	const text = lines[line] ?? "";
	const quote = /^(?:[ \t]*>[ \t]?)+/.exec(text)?.[0];
	if (quote === undefined) {
		const indent = " ".repeat(listItemColumnAt(lines, line, ch));
		// `- > text`: the quote opens on the item line (#652). The marker becomes
		// continuation indent and the quote is resolved on the rest of the line.
		const head = NESTED_LIST_HEAD_RE.exec(text)?.[0];
		if (indent === "" || head === undefined || text[head.length] !== ">") {
			return indent;
		}
		const inQuote = containerPrefixAt(
			[text.slice(head.length)],
			0,
			Math.max(0, ch - head.length),
		);
		return indent + inQuote;
	}
	if (ch < quote.trimEnd().length) return "";
	const depth = quoteDepth(text);
	// List items are resolved within this quote only, with its markers removed.
	let start = line;
	while (start > 0 && quoteDepth(lines[start - 1] ?? "") >= depth) start--;
	const block = lines.slice(start, line + 1);
	// `- > - item`: the quote opened on a list item line (#661). Its text after
	// the outer marker heads the quote, if every line stays inside that item.
	const opener = lines[start - 1] ?? "";
	const head = NESTED_LIST_HEAD_RE.exec(opener)?.[0];
	if (head !== undefined && quoteDepth(opener.slice(head.length)) >= depth) {
		const column = textColumns(head);
		const inItem = block.every((l) => {
			const indent = leadingColumns(l);
			return indent >= column && indent <= column + 3;
		});
		if (inItem) block.unshift(opener.slice(head.length));
	}
	const inner = block.map((l) => stripQuoteDepth(l, depth));
	const nested = containerPrefixAt(
		inner,
		inner.length - 1,
		Math.max(0, ch - quote.length),
	);
	const marker = quote.endsWith(">") ? `${quote} ` : quote;
	return marker + nested;
}

/**
 * Yields every fenced code block outside HTML comments and raw HTML blocks, in
 * document order. A fence marker inside a `<!-- ... -->` comment is hidden
 * text, not a code block, so it is skipped (#434). Comment markers inside a
 * fence body are literal code and never reach `advanceCommentState`.
 */
function* scanFences(
	lines: readonly string[],
	onIndentedCode?: (line: number) => void,
	// Code and HTML block body lines, and list markers in comments, seen so far.
	opaque = new Set<number>(),
): Generator<ScannedFence> {
	let state: InlineState = { comment: false, span: 0, obsidian: false };
	let rawHtmlTag: string | null = null;
	let rawHtmlDepth = 0;
	let rawHtmlListColumn = 0;
	let rawHtmlListQuoteDepth: number | null = null;
	let rawHtmlQuotedColumn = 0;
	let blockHtml = false;
	let blockHtmlDepth = 0;
	let blockHtmlListColumn = 0;
	let blockHtmlListQuoteDepth: number | null = null;
	let blockHtmlQuotedColumn = 0;
	// Blockquote depth at which the open HTML comment started.
	let commentDepth = 0;
	// Content column of the list item the open comment started in (0 = none).
	let commentListColumn = 0;
	// Quote depth measured before the item's content column (`- > <!--`, #717).
	let commentListQuoteDepth: number | null = null;
	// Content column of a child list opened inside that quote (`- > - <!--`, #823).
	let commentQuotedColumn = 0;
	// The comment is an HTML block, not one opened mid-paragraph (#837).
	let commentStartsBlock = false;
	let prevBlank = true;
	let prevCode = false;
	// Indent that continues code opened on a list marker line, or 0.
	let listCodeColumn = 0;
	// True while the previous line was paragraph text (type 7 HTML cannot
	// interrupt it).
	let inParagraph = false;
	// Container of the open paragraph: quote depth and list content column.
	let paragraphDepth = 0;
	let paragraphListColumn = 0;
	let paragraphItemQuote: ReturnType<typeof quoteInItem> = null;
	// The previous line closed a comment block, so no paragraph is open there
	// although `inParagraph` is set.
	let closedComment = false;
	// Likewise past the delimiter row of a GFM table: a table is no paragraph.
	let inTable = false;
	for (let i = frontmatterEnd(lines); i < lines.length; i++) {
		const line = lines[i] ?? "";
		const afterComment = closedComment;
		closedComment = false;
		if (!inParagraph) inTable = false;
		// A code span opened on a heading cannot continue past it (#769).
		let onHeading = false;
		// An HTML comment opened inside a blockquote ends where the quote does
		// (#504); a line with fewer `>` markers leaves the container.
		if (state.comment && quoteDepth(line) < commentDepth) {
			state = { comment: false, span: 0, obsidian: false };
		}
		// An HTML comment opened in a list item ends where the item does (#506).
		if (
			state.comment &&
			commentListColumn >= 2 &&
			!BLANK_LINE_RE.test(line) &&
			!BLANK_LINE_RE.test(stripQuotes(line)) &&
			htmlItemIndent(line, commentListQuoteDepth) < commentListColumn
		) {
			state = { comment: false, span: 0, obsidian: false };
			if (commentStartsBlock) opaque.add(itemEndMark(i));
		}
		// So does one in a list nested in the item's quote (#823).
		if (
			state.comment &&
			leavesQuotedList(line, commentDepth, commentQuotedColumn)
		) {
			state = { comment: false, span: 0, obsidian: false };
		}
		// An HTML block inside a blockquote ends where the quote does.
		if (rawHtmlTag !== null && quoteDepth(line) < rawHtmlDepth) {
			rawHtmlTag = null;
		}
		// A raw HTML block in a list item ends where the item does.
		if (
			rawHtmlTag !== null &&
			rawHtmlListColumn >= 2 &&
			!BLANK_LINE_RE.test(line) &&
			htmlItemIndent(line, rawHtmlListQuoteDepth) < rawHtmlListColumn
		) {
			rawHtmlTag = null;
			opaque.add(itemEndMark(i));
		}
		// So does one in a list nested in the item's quote (#817).
		if (
			rawHtmlTag !== null &&
			leavesQuotedList(line, rawHtmlDepth, rawHtmlQuotedColumn)
		) {
			rawHtmlTag = null;
		}
		if (rawHtmlTag !== null) {
			if (closesRawHtml(line, rawHtmlTag)) rawHtmlTag = null;
			opaque.add(i);
			continue;
		}
		if (
			blockHtml &&
			blockHtmlListColumn >= 2 &&
			!BLANK_LINE_RE.test(line) &&
			htmlItemIndent(line, blockHtmlListQuoteDepth ?? blockHtmlDepth) <
				blockHtmlListColumn
		) {
			blockHtml = false;
			opaque.add(itemEndMark(i));
		}
		// A type 6 HTML block ends at a blank line or where its quote ends. Only
		// the block's own quote markers are removed: a further `>` is body text
		// (#783).
		if (
			blockHtml &&
			(quoteDepth(line) < blockHtmlDepth ||
				BLANK_LINE_RE.test(stripQuoteDepth(line, blockHtmlDepth)) ||
				leavesQuotedList(line, blockHtmlDepth, blockHtmlQuotedColumn))
		) {
			blockHtml = false;
		}
		if (blockHtml) {
			opaque.add(i);
			prevBlank = false;
			prevCode = false;
			inParagraph = false;
			continue;
		}
		if (BLANK_LINE_RE.test(line)) {
			// A blank line ends the paragraph, so an unclosed code span cannot
			// continue past it. An open comment does continue.
			state = { ...state, span: 0 };
			prevBlank = true;
			inParagraph = false;
			continue;
		}
		// A quote line with no text also ends the paragraph (#776).
		const quotedBlank: boolean =
			quoteDepth(line) > 0 &&
			BLANK_LINE_RE.test(stripQuotes(line)) &&
			!(
				inParagraph &&
				isLiteralQuote(line, lines[i - 1] ?? "", paragraphListColumn)
			);
		// Inside either kind of comment, fence markers are hidden text.
		if (!state.comment && !state.obsidian) {
			const open = parseOpenFence(lines, i, opaque);
			if (open) {
				const { closeLine, end } = findClose(lines, i, open, opaque);
				yield { openLine: i, open, closeLine, end };
				// The open line may carry the item's marker, so it stays visible.
				for (let k = i + 1; k < end; k++) opaque.add(k);
				// An unclosed block runs to the end of its container; resume
				// scanning after it.
				i = end - 1;
				state = { comment: false, span: 0, obsidian: false };
				// Indented code may directly follow a fenced block (#582).
				prevBlank = true;
				prevCode = false;
				inParagraph = false;
				continue;
			}
			const html = htmlBlockText(lines, i, opaque);
			// `-     <pre>` starts the item with indented code, not an HTML block
			// (#677).
			const listCode = listCodeHead(stripQuotes(line));
			const closer = listCode === null ? rawHtmlBlockCloser(html.text) : null;
			if (closer !== null) {
				if (!closesRawHtml(html.text, closer)) {
					rawHtmlTag = closer;
					rawHtmlDepth = html.depth;
					rawHtmlListColumn = html.listColumn;
					rawHtmlListQuoteDepth = html.listQuoteDepth;
					rawHtmlQuotedColumn = html.quotedColumn;
				}
				inParagraph = false;
				// No paragraph is open once the block ends, so indented code may
				// directly follow it (#764). Body lines leave these untouched.
				prevBlank = true;
				prevCode = false;
				continue;
			}
			// A new quote or a new list item ends the open paragraph, so a lone tag
			// there starts an HTML block (#784).
			const item =
				paragraphItemQuote?.depth === quoteDepth(line)
					? paragraphItemQuote
					: { depth: paragraphDepth, column: paragraphListColumn };
			const newContainer: boolean =
				(quoteDepth(line) > item.depth &&
					!isLiteralQuote(line, lines[i - 1] ?? "", paragraphListColumn)) ||
				startsListItem(line, item.depth, item.column);
			if (
				listCode === null &&
				(startsBlockHtml(html.text) ||
					((!inParagraph || newContainer) && startsLoneTagHtml(html.text)))
			) {
				blockHtml = true;
				blockHtmlDepth = html.depth;
				blockHtmlListColumn = html.listColumn;
				blockHtmlListQuoteDepth = html.listQuoteDepth;
				blockHtmlQuotedColumn = html.quotedColumn;
				prevBlank = false;
				prevCode = false;
				inParagraph = false;
				continue;
			}
			// An unquoted line indented 4+ columns that starts a block (after a
			// blank line, or continuing indented code) outside a list item is an
			// indented code block: `<!--` there is literal text (#442).
			// Inside a blockquote the container is removed first, so the text after
			// the `>` markers gets the same treatment outside a quoted list item
			// (#502).
			// A `>` indented 4+ columns outside a list is code text, not a quote.
			const depth =
				quoteDepth(line) > 0 &&
				leadingColumns(line) >= 4 &&
				isUnquotedIndentedCode(lines, i, opaque)
					? 0
					: quoteDepth(line);
			const continuesListCode =
				listCodeColumn > 0 &&
				leadingColumns(stripQuotes(line)) >= listCodeColumn;
			if (listCode !== null) {
				// Content starts one column after the marker; code 4 columns further.
				listCodeColumn = textColumns(listCode) + 5;
			} else if (!continuesListCode) {
				listCodeColumn = 0;
			}
			const indentedCode: boolean =
				listCode !== null ||
				continuesListCode ||
				((prevBlank || prevCode || startsAfterBlock(lines, i)) &&
					(hasCodeIndentAfterQuote(lines, i, opaque) ||
						(depth === 0
							? isUnquotedIndentedCode(lines, i, opaque)
							: isQuotedIndentedCode(lines, i, depth, opaque))));
			prevBlank = false;
			prevCode = indentedCode;
			// An ATX heading is a complete block, not paragraph text (#583); so are
			// a thematic break and a setext underline, which ends its heading (#597).
			// An underline outside the paragraph's container is a lazy continuation.
			const text = stripQuotes(line);
			const indent = leadingColumns(text);
			const setextUnderline: boolean =
				inParagraph &&
				SETEXT_UNDERLINE_RE.test(text) &&
				quoteDepth(line) === paragraphDepth &&
				indent >= paragraphListColumn;
			onHeading =
				ATX_HEADING_RE.test(html.text) &&
				!(
					inParagraph &&
					isLazyListLine(line, paragraphDepth, paragraphListColumn)
				);
			const endsBlock: boolean =
				onHeading ||
				THEMATIC_BREAK_RE.test(text) ||
				THEMATIC_BREAK_RE.test(html.text) ||
				setextUnderline;
			// A marker that cannot interrupt the paragraph opens no item.
			const lazy: boolean =
				inParagraph &&
				!afterComment &&
				!inTable &&
				isLazyListLine(line, paragraphDepth, paragraphListColumn);
			const itemColumn = lazy ? null : listContentColumn(text);
			if (itemColumn !== null) inTable = false;
			else if (
				inParagraph &&
				isTableDelimiter(text) &&
				(lines[i - 1] ?? "").includes("|")
			) {
				inTable = true;
			}
			// Later lines must not see an item there either (#841). A line that
			// left the paragraph's quote starts a list after all.
			if (
				lazy &&
				quoteDepth(line) === paragraphDepth &&
				LIST_MARKER_RE.test(text)
			) {
				opaque.add(codeLineMark(i));
				opaque.add(lazyMarkerMark(i));
			}
			if (
				!inParagraph ||
				itemColumn !== null ||
				quoteDepth(line) > paragraphDepth
			) {
				paragraphDepth = quoteDepth(line);
				paragraphListColumn =
					itemColumn ??
					enclosingListColumn(lines, i, indent, paragraphDepth, opaque);
				paragraphItemQuote = quoteInItem(line);
			}
			inParagraph = !indentedCode && !endsBlock && !quotedBlank;
			if (indentedCode) {
				// `-     code` still opens its item, so only other code lines are marked.
				if (listCode === null) opaque.add(codeLineMark(i));
				onIndentedCode?.(i);
				continue;
			}
		} else {
			// The line starts inside a comment, so a list marker on it is hidden
			// text and opens no item (#763). Other comment lines stay visible, as
			// they can still end an enclosing item.
			if (LIST_MARKER_RE.test(stripQuotes(line))) opaque.add(i);
			prevBlank = false;
			prevCode = false;
			inParagraph = !quotedBlank;
		}
		const wasComment = state.comment;
		const wasObsidian = state.obsidian;
		const laterCloser = (n: number): boolean => {
			if (onHeading) return false;
			for (let k = i + 1; k < lines.length; k++) {
				const next = lines[k] ?? "";
				// A blank line (quoted or not), a new quote, a new list item, a fence
				// opener, an HTML block, a heading, a thematic break or a setext
				// underline ends the paragraph; backticks in the fence body are code,
				// not a span closer.
				const nextText = stripQuotes(next);
				// A `>` indented 4+ columns past the container is paragraph text.
				const literalQuote = isLiteralQuote(next, line, paragraphListColumn);
				const item =
					paragraphItemQuote?.depth === quoteDepth(next)
						? paragraphItemQuote
						: { depth: paragraphDepth, column: paragraphListColumn };
				if (
					BLANK_LINE_RE.test(literalQuote ? next : nextText) ||
					// Deeper than both this line and the paragraph: a quote starts
					// there (#785). A lazy line may be shallower than the paragraph.
					(!literalQuote &&
						quoteDepth(next) > Math.max(quoteDepth(line), item.depth)) ||
					(!literalQuote && startsListItem(next, item.depth, item.column)) ||
					THEMATIC_BREAK_RE.test(nextText) ||
					(THEMATIC_BREAK_RE.test(htmlBlockText(lines, k, opaque).text) &&
						!isLazyListLine(next, paragraphDepth, paragraphListColumn)) ||
					(SETEXT_UNDERLINE_RE.test(nextText) &&
						quoteDepth(next) === paragraphDepth &&
						leadingColumns(nextText) >= paragraphListColumn) ||
					parseOpenFence(lines, k, opaque) !== null ||
					(!literalQuote &&
						interruptsAsHtmlBlock(htmlBlockText(lines, k, opaque).text) &&
						!isLazyListLine(next, item.depth, item.column)) ||
					(ATX_HEADING_RE.test(htmlBlockText(lines, k, opaque).text) &&
						!isLazyListLine(next, paragraphDepth, paragraphListColumn))
				) {
					return false;
				}
				if (findBacktickRun(next, n, 0) !== -1) return true;
			}
			return false;
		};
		state = advanceInlineState(line, state, laterCloser);
		closedComment =
			!state.comment &&
			!state.obsidian &&
			(wasObsidian ||
				(wasComment
					? commentStartsBlock
					: /^ {0,3}<!--/.test(htmlBlockText(lines, i, opaque).text) ||
						OBSIDIAN_COMMENT_LINE_RE.test(stripQuotes(line))));
		if (!wasComment && state.comment) {
			const opener = htmlBlockText(lines, i, opaque);
			// Includes a quote opened behind the list marker (`- > <!--`, #816).
			commentDepth = opener.depth;
			commentListColumn = opener.listColumn;
			commentListQuoteDepth = opener.listQuoteDepth;
			commentQuotedColumn = opener.quotedColumn;
			commentStartsBlock = /^ {0,3}<!--/.test(opener.text);
		}
	}
}

/**
 * Lists every *closed* `tdsl` fenced code block in the document, as
 * `{ openLine, closeLine }` pairs (same 0-indexed, half-open-body convention
 * as `findTdslFenceAtCursor`'s `found` result).
 *
 * Unlike `findTdslFenceAtCursor`, an unclosed trailing tdsl block is silently
 * omitted rather than reported as an error: this function feeds the editor
 * syntax-highlighting extension, which has nothing useful to highlight (or
 * decorate) without a close fence, and no cursor position to report a
 * `missing-close` diagnostic against.
 */
export function listTdslFenceRanges(
	lines: readonly string[],
): TdslFenceRange[] {
	const ranges: TdslFenceRange[] = [];

	for (const { openLine, open, closeLine } of scanFences(lines)) {
		if (closeLine !== -1 && isTdsl(open))
			ranges.push({ openLine, closeLine, prefix: open.prefix });
	}

	return ranges;
}
