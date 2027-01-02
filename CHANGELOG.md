# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Directives** — `//!` directives that are ignored (unknown keys, invalid values, a missing colon after a known key) are now listed as warnings with their line and column ([#517](https://github.com/keroway/obsidian-tdsl/issues/517), [#534](https://github.com/keroway/obsidian-tdsl/issues/534), [#544](https://github.com/keroway/obsidian-tdsl/issues/544), [#555](https://github.com/keroway/obsidian-tdsl/issues/555), [#569](https://github.com/keroway/obsidian-tdsl/issues/569))
- **Directives** — `//! scale: auto`, `//! theme: auto` and `//! layout_style: auto` return a single block to the automatic value when the matching default setting is fixed ([#669](https://github.com/keroway/obsidian-tdsl/issues/669))
- **Pan/zoom** — timelines can be zoomed, panned and reset with the keyboard (`+` / `-`, arrow keys, `0`) after focusing them ([#752](https://github.com/keroway/obsidian-tdsl/issues/752))

### Fixed

- **Preview** — an SVG that cannot be parsed as XML is no longer cached, so the next render generates it again ([#847](https://github.com/keroway/obsidian-tdsl/issues/847))
- **Editor** — a quoted `~~~tdsl` block in a list item is found by formatting, lint fixes and highlighting even when the item's paragraph continues on an unindented line ([#843](https://github.com/keroway/obsidian-tdsl/issues/843))
- **Editor** — a list inside a nested quote (`> > - item`) no longer applies to the outer quote, so an indented code example there is left alone by formatting, lint fixes and highlighting ([#842](https://github.com/keroway/obsidian-tdsl/issues/842))
- **Editor** — a number other than `1.` directly after a paragraph is no longer read as the start of a list, so an indented code example below it is left alone by formatting, lint fixes, highlighting and templates ([#841](https://github.com/keroway/obsidian-tdsl/issues/841))
- **Templates** — a line holding only a full-width or non-breaking space is no longer treated as blank around indented code, so a template can be inserted on it and on an indented line right after it ([#838](https://github.com/keroway/obsidian-tdsl/issues/838))
- **Editor** — a line holding only a full-width or non-breaking space now ends a `<pre>` block or HTML comment in a list item, so a `~~~tdsl` block after it is found by formatting, lint fixes and highlighting ([#837](https://github.com/keroway/obsidian-tdsl/issues/837))
- **Templates** — the built-in templates now give every item an `id`, so inserting one no longer shows `missing_id` lint warnings below the timeline ([#835](https://github.com/keroway/obsidian-tdsl/issues/835))
- **Editor** — in a quoted `~~~tdsl` block, a tab right after `>` now counts its full width, so a body `~~~` line indented 4 or more columns no longer ends the block early for formatting, lint fixes and highlighting ([#821](https://github.com/keroway/obsidian-tdsl/issues/821))
- **Editor** — a thematic break that ends only the inner list of `- - item` no longer ends the outer one, so a `~~~tdsl` block in the outer item is found by formatting, lint fixes and highlighting ([#822](https://github.com/keroway/obsidian-tdsl/issues/822))
- **Editor** — a `<pre>` or `<div>` block opened in a child list inside a quote (`- > - <pre>`) now ends where the child list does, so a `~~~tdsl` block after it in the same quote is found by formatting, lint fixes and highlighting ([#817](https://github.com/keroway/obsidian-tdsl/issues/817))
- **Editor** — an HTML comment opened in a child list inside a quote (`- > - <!--`) now ends where the child list does, so a `~~~tdsl` block after it in the same quote is found by formatting, lint fixes and highlighting ([#823](https://github.com/keroway/obsidian-tdsl/issues/823))
- **Editor** — an HTML comment opened in a quote behind a list marker (`- > <!--`) now ends where the quote does, so a `~~~tdsl` block after it in the same list item is found by formatting, lint fixes and highlighting ([#816](https://github.com/keroway/obsidian-tdsl/issues/816))
- **Editor** — a `- - -` or `* * *` thematic break is no longer read as a list item, so a quoted `~~~tdsl` example in indented code after it is no longer treated as a block by formatting, lint fixes and highlighting ([#815](https://github.com/keroway/obsidian-tdsl/issues/815))
- **Tooltip** — in the fullscreen preview, a tooltip near the right edge is now kept inside the visible area ([#804](https://github.com/keroway/obsidian-tdsl/issues/804))
- **PNG export** — the temporary object URL is now released when setting up the image throws synchronously ([#801](https://github.com/keroway/obsidian-tdsl/issues/801))
- **Templates** — a list marker inside an HTML comment no longer indents a template inserted after the comment ([#795](https://github.com/keroway/obsidian-tdsl/issues/795))
- **Editor** — a list marker inside an indented code block is no longer read as a list item, so a `~~~tdsl` example in indented code after it is no longer treated as a block by formatting, lint fixes and highlighting ([#794](https://github.com/keroway/obsidian-tdsl/issues/794))
- **Editor** — a stray backtick no longer pairs with one in an HTML block that interrupts the paragraph, so a `~~~tdsl` example inside a `%%` comment there is no longer treated as a block by formatting, lint fixes and highlighting ([#793](https://github.com/keroway/obsidian-tdsl/issues/793))
- **Editor** — a stray backtick no longer pairs with one inside a quote that starts later, so a `~~~tdsl` example inside an HTML comment there is no longer treated as a block by formatting, lint fixes and highlighting ([#785](https://github.com/keroway/obsidian-tdsl/issues/785))
- **Editor** — a lone tag at the start of a new quote or list item now opens an HTML block, so a `~~~tdsl` example inside it is no longer treated as a block by formatting, lint fixes and highlighting ([#784](https://github.com/keroway/obsidian-tdsl/issues/784))
- **Editor** — a line holding only `>` in the body of a `<div>` block no longer ends the block, so a `~~~tdsl` example inside it is no longer treated as a block by formatting, lint fixes and highlighting ([#783](https://github.com/keroway/obsidian-tdsl/issues/783))
- **Editor** — a blank quoted line now ends the paragraph, so a `~~~tdsl` example in an HTML block opened by a lone tag right after it is no longer treated as a block by formatting, lint fixes and highlighting ([#776](https://github.com/keroway/obsidian-tdsl/issues/776))
- **Editor** — a stray backtick no longer pairs with one past a blank quoted line or in the next list item, so a `~~~tdsl` example inside an HTML comment there is no longer treated as a block by formatting, lint fixes and highlighting ([#775](https://github.com/keroway/obsidian-tdsl/issues/775))
- **Editor** — a stray backtick before a thematic break or a setext heading underline no longer pairs with one after it, so a `~~~tdsl` example inside an HTML comment there is no longer treated as a block by formatting, lint fixes and highlighting ([#773](https://github.com/keroway/obsidian-tdsl/issues/773))
- **Editor** — a line containing only a non-breaking space no longer ends a multi-line code span, so a `<!--` inside that span no longer hides later `~~~tdsl` blocks from formatting, lint fixes and highlighting ([#770](https://github.com/keroway/obsidian-tdsl/issues/770))
- **Editor** — a stray backtick on a `#` heading no longer pairs with one in the next paragraph, so a `~~~tdsl` example inside an HTML comment there is no longer treated as a block by formatting, lint fixes and highlighting ([#769](https://github.com/keroway/obsidian-tdsl/issues/769))
- **Editor** — indented code directly after a `<pre>` block that follows a paragraph is now recognized, so a `<!--` in it no longer hides later `~~~tdsl` blocks from formatting, lint fixes and highlighting ([#764](https://github.com/keroway/obsidian-tdsl/issues/764))
- **Pan/zoom** — the READMEs and the `Enable pan/zoom` setting description now say that double-clicking a timeline resets the view ([#751](https://github.com/keroway/obsidian-tdsl/issues/751))
- **Mobile** — regular expression lookbehind is no longer used, so the bundle does not contain syntax that Safari before iOS 16.4 cannot parse ([#748](https://github.com/keroway/obsidian-tdsl/issues/748))
- **Editor** — a list marker inside an HTML or `%%` comment, or inside a quoted `<pre>` body, no longer counts as a list item, so later `~~~tdsl` blocks are judged without it by formatting, lint fixes and highlighting ([#763](https://github.com/keroway/obsidian-tdsl/issues/763))
- **Editor** — a `~~~tdsl` example inside `<pre>` or `<div>` opened behind a list marker, a quote and a child list marker (`- > - <pre>`) is no longer treated as a block by formatting, lint fixes and highlighting ([#718](https://github.com/keroway/obsidian-tdsl/issues/718))
- **Editor** — an HTML comment opened in a quote behind a list marker (`- > <!--`) is no longer closed by continuation lines that stay inside the list item, so a `~~~tdsl` example inside it is no longer treated as a block by formatting, lint fixes and highlighting ([#717](https://github.com/keroway/obsidian-tdsl/issues/717))
- **Editor** — a list marker inside a `<pre>` body no longer counts as a list item, so an indented `~~~tdsl` example after the closing tag is no longer treated as a block by formatting, lint fixes and highlighting ([#716](https://github.com/keroway/obsidian-tdsl/issues/716))
- **Editor** — the 5-column gap after a list marker that makes the rest indented code is now measured in columns, so a `~~~tdsl` example written with a tab after the marker is no longer treated as a block by formatting, lint fixes and highlighting ([#712](https://github.com/keroway/obsidian-tdsl/issues/712))
- **Editor** — a `~~~tdsl` example indented 4+ columns after an outer quote marker (`- >     ~~~tdsl`, `>     > ~~~tdsl`) is indented code, so formatting, lint fixes and highlighting no longer treat it as a block ([#711](https://github.com/keroway/obsidian-tdsl/issues/711))
- **Editor** — an indented `~~~tdsl` block that follows a list item's continuation line is now recognized, so formatting, lint fixes and highlighting find it ([#710](https://github.com/keroway/obsidian-tdsl/issues/710))
- **Editor** — a fence whose opening line alternates quotes and lists (`- > - > ~~~tdsl`) is now recognized, so formatting, lint fixes and highlighting find it and no longer treat a `~~~tdsl` example inside another language's block of that shape as a block ([#706](https://github.com/keroway/obsidian-tdsl/issues/706))
- **Editor** — a line holding only non-breaking spaces (U+00A0) no longer ends a block-level HTML block such as `<div>`, so a `~~~tdsl` example inside it is no longer treated as a block by formatting, lint fixes and highlighting ([#705](https://github.com/keroway/obsidian-tdsl/issues/705))
- **Editor** — a `>` indented 4+ columns outside a list is code text, so a `~~~tdsl` example written after it is no longer treated as a block by formatting, lint fixes and highlighting ([#704](https://github.com/keroway/obsidian-tdsl/issues/704))
- **Settings** — settings changed outside Obsidian (for example by a sync service) are now reloaded, and open previews and the settings tab are updated, so a later change no longer writes the old settings back over them; this requires Obsidian 1.5.7 or later ([#700](https://github.com/keroway/obsidian-tdsl/issues/700))
- **Print** — a large diagram still waiting for `Render diagram` no longer prints as a lone button: the button is left out and the message stays, saying that the diagram is not printed ([#699](https://github.com/keroway/obsidian-tdsl/issues/699))
- **Links** — the syntax reference link shown with compile errors and the README landing page link now point to `tdsl.keroway.com`, replacing the `pages.dev` address that is going to be retired ([#695](https://github.com/keroway/obsidian-tdsl/issues/695))
- **Editor** — a line holding only non-breaking spaces (U+00A0) that falls short of a list item's indent is no longer treated as blank, so an unclosed `tdsl` fence in the item no longer pulls the lines after it into formatting, lint fixes and highlighting ([#683](https://github.com/keroway/obsidian-tdsl/issues/683))
- **Editor** — a `~~~tdsl` example inside an HTML block that opens in a quote behind a list marker (`- > <pre>`) is no longer treated as a block by formatting, lint fixes and highlighting ([#682](https://github.com/keroway/obsidian-tdsl/issues/682))
- **Editor** — HTML that opens on a list continuation line indented 2–3 columns now ends with the list item, so a `tdsl` block after the list is formatted, lint-fixed and highlighted again ([#681](https://github.com/keroway/obsidian-tdsl/issues/681))
- **Templates** — `Insert timeline template` no longer treats indented code that starts with a tag after 5+ spaces behind a list marker (`-     <pre>`) as outside a code block ([#677](https://github.com/keroway/obsidian-tdsl/issues/677))
- **Editor** — a `~~~tdsl` example inside a raw HTML block that opens behind nested list markers (`- - <pre>`, `- - <div>`) is no longer treated as a block by formatting, lint fixes and highlighting ([#675](https://github.com/keroway/obsidian-tdsl/issues/675))
- **Editor** — `<!--` written inside an Obsidian `%%` comment no longer hides the `tdsl` blocks after it from formatting, lint fixes and highlighting ([#676](https://github.com/keroway/obsidian-tdsl/issues/676))
- **Theme** — with an explicit theme that differs from Obsidian's light / dark mode, the data table and other text are no longer unreadable: the diagram is painted with the theme's background in the preview, and SVG / PNG exports now have an opaque background instead of a transparent one ([#668](https://github.com/keroway/obsidian-tdsl/issues/668))
- **Tooltip** — a long `note` or `link` now wraps inside the item tooltip instead of running past its box; line breaks are kept, and in fullscreen the tooltip opens above the item when it would be cut off at the bottom ([#670](https://github.com/keroway/obsidian-tdsl/issues/670))
- **Templates** — `Insert timeline template` on a continuation line of a child list in a quote opened on a list item line (`- > - …`) now indents the block to the child item's content column ([#661](https://github.com/keroway/obsidian-tdsl/issues/661))
- **Editor** — a `tdsl` fence in a list nested in a quote on a list item line (`- > - ~~~tdsl`) now ends at the first line that leaves the child list, so formatting no longer pulls that line into the block ([#660](https://github.com/keroway/obsidian-tdsl/issues/660))
- **Editor** — a `tdsl` fence in a quote opened on a list item line inside another quote (`> - > ~~~tdsl`) is now detected by the format / lint fix commands and highlighted ([#656](https://github.com/keroway/obsidian-tdsl/issues/656))
- **Templates** — `Insert timeline template` in a block quote that opens on a list item line (`- > …`) now repeats the quote markers on every line, so the quote is no longer split ([#652](https://github.com/keroway/obsidian-tdsl/issues/652))
- **Theme** — the static legend (`//! legend: on`) no longer stays a white box in dark / pastel themes: its box and text follow the theme in the preview, SVG / PNG exports and standalone HTML ([#642](https://github.com/keroway/obsidian-tdsl/issues/642))
- **Commands** — `Format current tdsl block` and `Fix lint issues in current tdsl block` now leave the block unchanged and show a notice when the result would no longer parse, as happens when a multi-line block comment is joined behind a line comment ([#640](https://github.com/keroway/obsidian-tdsl/issues/640))
- **Theme** — time axis tick lines for `hour` / `minute` / `second` are now drawn, and `month` / `day` ticks follow the theme, in the preview, SVG / PNG exports and standalone HTML ([#637](https://github.com/keroway/obsidian-tdsl/issues/637))
- **Theme** — the `group-bands` layout's background bands are now painted like lane bands in the preview and in SVG / PNG exports, instead of having no fill rule ([#636](https://github.com/keroway/obsidian-tdsl/issues/636))
- **Docs** — the README no longer lists `julian` as a `calendar` value; only `proleptic_gregorian` is supported ([#632](https://github.com/keroway/obsidian-tdsl/issues/632))
- **Templates** — `Insert timeline template` inside a block quote or callout now repeats the quote markers (and any quoted list indent) on every line, so the quote is no longer split ([#618](https://github.com/keroway/obsidian-tdsl/issues/618))
- **Versioning** — `pnpm version` now fails without writing anything when `versions.json` is not a JSON object or cannot be parsed ([#619](https://github.com/keroway/obsidian-tdsl/issues/619))
- **Settings** — closing the settings tab before the scale and lane height inputs are committed now saves and re-renders once, with both final values ([#614](https://github.com/keroway/obsidian-tdsl/issues/614))
- **Preview** — an `import wikidata` block is now reported by a single "not executed" notice with its line, instead of an English notice plus the renderer's info line ([#613](https://github.com/keroway/obsidian-tdsl/issues/613))
- **Pan/zoom** — wheel input whose horizontal component is larger than the vertical one no longer zooms or cancels the event, so it scrolls sideways ([#698](https://github.com/keroway/obsidian-tdsl/issues/698))
- **Pan/zoom** — a wheel event that cannot change the zoom (zooming out on the whole diagram, or in at the maximum) is no longer cancelled, so the note keeps scrolling ([#612](https://github.com/keroway/obsidian-tdsl/issues/612))
- **Settings** — when saving settings fails, open previews now re-render with the in-session change instead of staying on the previous settings ([#608](https://github.com/keroway/obsidian-tdsl/issues/608))
- **Editor** — an unclosed `tdsl` fence in a quote opened on a list item line now ends where the item does, so formatting no longer pulls a following quote outside the list into the block ([#606](https://github.com/keroway/obsidian-tdsl/issues/606))
- **Directives** — a `//!` that follows a lone CR (U+000D) inside a line comment is no longer applied or warned about as a render directive ([#603](https://github.com/keroway/obsidian-tdsl/issues/603))
- **Templates** — `Insert timeline template` no longer inserts a fence inside a comment or raw HTML block, where it would not be detected; a notice asks you to move into the body ([#592](https://github.com/keroway/obsidian-tdsl/issues/592))
- **Templates** — `Insert timeline template` no longer breaks a note's YAML frontmatter: with the cursor inside it, nothing is inserted and a notice asks you to move into the body ([#589](https://github.com/keroway/obsidian-tdsl/issues/589))
- **Fence detection** — a `tdsl` fence inside a block quote or list no longer ends at a body marker indented 4+ columns past the container's content ([#588](https://github.com/keroway/obsidian-tdsl/issues/588))
- **Fence detection** — a `tdsl` fence inside a lone-tag HTML block (such as `<span>`) that directly follows a `#` heading is no longer detected ([#583](https://github.com/keroway/obsidian-tdsl/issues/583))
- **Templates** — `Insert timeline template` no longer splits an indented code block: with the cursor inside one, nothing is inserted ([#582](https://github.com/keroway/obsidian-tdsl/issues/582))
- **Diagnostics** — rejected clipboard writes (Copy SVG / Copy standalone HTML / Copy PNG) log the original exception to the console ([#579](https://github.com/keroway/obsidian-tdsl/issues/579))
- **Directives** — a `//!` that follows U+2028 / U+2029 inside a line comment is no longer applied or warned about as a render directive ([#576](https://github.com/keroway/obsidian-tdsl/issues/576))
- **Templates** — `Insert timeline template` no longer breaks an existing code block: with the cursor inside one, nothing is inserted and a notice asks you to move outside it ([#575](https://github.com/keroway/obsidian-tdsl/issues/575))
- **Fence detection** — a blank line at which the quote depth changes now ends an indented code block inside a quote ([#765](https://github.com/keroway/obsidian-tdsl/issues/765))
- **Templates** — `Insert timeline template` inside a list item now indents the block to the item's content, so it stays part of the item ([#607](https://github.com/keroway/obsidian-tdsl/issues/607))
- **Settings** — when loading the saved settings fails, the plugin now starts with the default settings ([#602](https://github.com/keroway/obsidian-tdsl/issues/602))
- **Fence detection** — a line with non-breaking spaces or similar characters after the backticks or tildes no longer closes a `tdsl` fence ([#598](https://github.com/keroway/obsidian-tdsl/issues/598))
- **Fence detection** — a lone tag directly after a thematic break or a setext heading now opens an HTML block, so a `tdsl` example inside it is not treated as a block ([#597](https://github.com/keroway/obsidian-tdsl/issues/597))
- **Fence detection** — indented code that starts right after a list marker, including in nested lists inside quotes, is no longer treated as a `tdsl` fence ([#596](https://github.com/keroway/obsidian-tdsl/issues/596))
- **Tooltip** — a focused item's tooltip closed with Escape no longer reappears when the pointer leaves another item ([#571](https://github.com/keroway/obsidian-tdsl/issues/571))
- **Diagnostics** — `Line N` links now move the cursor to the reported column, and errors for an undefined lane now have such a link ([#554](https://github.com/keroway/obsidian-tdsl/issues/554), [#566](https://github.com/keroway/obsidian-tdsl/issues/566))
- **Settings** — an exception while re-rendering one preview no longer stops the remaining previews from re-rendering ([#565](https://github.com/keroway/obsidian-tdsl/issues/565))
- **Editor** — a `//!` directive that follows a block comment on the same line is now highlighted as a directive ([#562](https://github.com/keroway/obsidian-tdsl/issues/562))
- **Large diagrams** — the item count that decides whether to ask for `Render diagram` no longer counts words in comments and strings, hyphenated identifiers, a lane named `span`, or item property values such as `origin span` ([#540](https://github.com/keroway/obsidian-tdsl/issues/540), [#543](https://github.com/keroway/obsidian-tdsl/issues/543), [#559](https://github.com/keroway/obsidian-tdsl/issues/559), [#561](https://github.com/keroway/obsidian-tdsl/issues/561))
- **Settings** — a decimal `Default lane height` is now reported by a notice when it is rounded down ([#550](https://github.com/keroway/obsidian-tdsl/issues/550))
- **Rendering** — when the diagram size becomes non-finite, an error naming `scale` or `lane_height` is shown ([#545](https://github.com/keroway/obsidian-tdsl/issues/545), [#549](https://github.com/keroway/obsidian-tdsl/issues/549))
- **Preview** — `import wikidata` written on the same line as a declaration is now detected and reported ([#535](https://github.com/keroway/obsidian-tdsl/issues/535))
- **Directives** — a blank `//! lane_height:` no longer overrides the `Default lane height` setting with `0` ([#533](https://github.com/keroway/obsidian-tdsl/issues/533))
- **Fence detection** — more `tdsl` fences in lists and quotes are now detected: after several list markers on one line, in quotes and lists that alternate, and when the opening fence is indented past the item's content column ([#520](https://github.com/keroway/obsidian-tdsl/issues/520), [#523](https://github.com/keroway/obsidian-tdsl/issues/523), [#525](https://github.com/keroway/obsidian-tdsl/issues/525), [#531](https://github.com/keroway/obsidian-tdsl/issues/531), [#539](https://github.com/keroway/obsidian-tdsl/issues/539))
- **Fence detection** — `tdsl` fences in indented code inside list items and in Obsidian `%%` comments are no longer detected, and `%%` inside inline code no longer starts a comment ([#519](https://github.com/keroway/obsidian-tdsl/issues/519), [#526](https://github.com/keroway/obsidian-tdsl/issues/526), [#529](https://github.com/keroway/obsidian-tdsl/issues/529))
- **Fence detection** — `tdsl` fences inside HTML comments, HTML blocks (`pre` / `script` / `div` / `span` / custom tags, declarations, processing instructions, CDATA), YAML frontmatter and indented code inside block quotes are no longer detected; unclosed HTML comments or backticks inside lists/quotes no longer hide fences that follow them ([#435](https://github.com/keroway/obsidian-tdsl/pull/435), [#443](https://github.com/keroway/obsidian-tdsl/pull/443), [#444](https://github.com/keroway/obsidian-tdsl/pull/444), [#454](https://github.com/keroway/obsidian-tdsl/pull/454), [#467](https://github.com/keroway/obsidian-tdsl/pull/467), [#469](https://github.com/keroway/obsidian-tdsl/pull/469), [#473](https://github.com/keroway/obsidian-tdsl/pull/473), [#490](https://github.com/keroway/obsidian-tdsl/pull/490), [#494](https://github.com/keroway/obsidian-tdsl/pull/494), [#496](https://github.com/keroway/obsidian-tdsl/pull/496), [#499](https://github.com/keroway/obsidian-tdsl/pull/499), [#501](https://github.com/keroway/obsidian-tdsl/pull/501), [#503](https://github.com/keroway/obsidian-tdsl/pull/503), [#505](https://github.com/keroway/obsidian-tdsl/pull/505), [#507](https://github.com/keroway/obsidian-tdsl/pull/507), [#511](https://github.com/keroway/obsidian-tdsl/pull/511))
- **Theme** — `print` / `pastel` themes have their own colours, an explicit `dark` / `default` theme takes precedence over the screen mode for lane colours, and event labels (inside and outside bars) follow the theme text colour ([#436](https://github.com/keroway/obsidian-tdsl/pull/436), [#438](https://github.com/keroway/obsidian-tdsl/pull/438), [#440](https://github.com/keroway/obsidian-tdsl/pull/440), [#414](https://github.com/keroway/obsidian-tdsl/pull/414), [#415](https://github.com/keroway/obsidian-tdsl/pull/415), [#452](https://github.com/keroway/obsidian-tdsl/pull/452))
- **Rendering** — items ending at `now` are drawn dashed in the preview and SVG export ([#411](https://github.com/keroway/obsidian-tdsl/pull/411))
- **Export** — SVG export and Copy standalone HTML embed theme-specific lane colour variables, apply the resolved scale, and keep label, header, legend, table and detail-panel colours correct in dark themes; export date labels are no longer overridden by the renderer's built-in CSS; standalone HTML degradation is reported via a Notice ([#409](https://github.com/keroway/obsidian-tdsl/pull/409), [#417](https://github.com/keroway/obsidian-tdsl/pull/417), [#419](https://github.com/keroway/obsidian-tdsl/pull/419), [#429](https://github.com/keroway/obsidian-tdsl/pull/429), [#447](https://github.com/keroway/obsidian-tdsl/pull/447), [#448](https://github.com/keroway/obsidian-tdsl/pull/448), [#451](https://github.com/keroway/obsidian-tdsl/pull/451), [#461](https://github.com/keroway/obsidian-tdsl/pull/461), [#478](https://github.com/keroway/obsidian-tdsl/pull/478), [#482](https://github.com/keroway/obsidian-tdsl/pull/482))
- **Accessibility** — the `title` property is used as the SVG accessible name (last one wins; an empty last title clears it), including titles after same-line `import`, between tokens with line comments, or without a space before the quote ([#424](https://github.com/keroway/obsidian-tdsl/pull/424), [#430](https://github.com/keroway/obsidian-tdsl/pull/430), [#432](https://github.com/keroway/obsidian-tdsl/pull/432), [#471](https://github.com/keroway/obsidian-tdsl/pull/471), [#488](https://github.com/keroway/obsidian-tdsl/pull/488), [#509](https://github.com/keroway/obsidian-tdsl/pull/509))
- **Cache** — the render cache key includes the UTC year, so a stale SVG is not reused after New Year ([#421](https://github.com/keroway/obsidian-tdsl/pull/421))
- **Diagnostics** — exceptions from export, initialisation and settings-save failures are logged to the console ([#457](https://github.com/keroway/obsidian-tdsl/pull/457), [#463](https://github.com/keroway/obsidian-tdsl/pull/463))

### Changed

- **Dependencies** — `@keroway/tdsl-wasm` updated to v3 (resolved 3.0.0). User-visible behaviour changes from upstream: duplicate properties within one block, unsupported calendars, invalid times and undeclared references are now rejected as errors, so notes that used to render may show a diagnostic; auto-generated lane IDs starting with a digit get a `lane_` prefix ([#491](https://github.com/keroway/obsidian-tdsl/issues/491))
- **Editor** — syntax highlighting recognises the new keywords `filter` / `entity` / `startswith` / `contains` / `to` ([#491](https://github.com/keroway/obsidian-tdsl/issues/491))

## [1.1.1] - 2026-11-03

### Fixed

- **Fence detection** — `tdsl` fences inside lists, block quotes and callouts are now detected and closed per CommonMark rules (indentation, tab stops, unclosed fences ending at the list/quote boundary, tab after the language name); 4-space indented code outside lists is no longer mistaken for a fence ([#305](https://github.com/keroway/obsidian-tdsl/pull/305), [#307](https://github.com/keroway/obsidian-tdsl/pull/307), [#319](https://github.com/keroway/obsidian-tdsl/pull/319), [#321](https://github.com/keroway/obsidian-tdsl/pull/321), [#325](https://github.com/keroway/obsidian-tdsl/pull/325), [#339](https://github.com/keroway/obsidian-tdsl/pull/339), [#342](https://github.com/keroway/obsidian-tdsl/pull/342), [#346](https://github.com/keroway/obsidian-tdsl/pull/346), [#348](https://github.com/keroway/obsidian-tdsl/pull/348), [#363](https://github.com/keroway/obsidian-tdsl/pull/363), [#369](https://github.com/keroway/obsidian-tdsl/pull/369), [#384](https://github.com/keroway/obsidian-tdsl/pull/384), [#385](https://github.com/keroway/obsidian-tdsl/pull/385), [#394](https://github.com/keroway/obsidian-tdsl/pull/394))
- **Directives** — empty, invalid-boolean and multi-line-string contents no longer corrupt render directives or trigger a false `import wikidata` notice; explicit `lane_height: 0` restores the renderer default ([#314](https://github.com/keroway/obsidian-tdsl/pull/314), [#327](https://github.com/keroway/obsidian-tdsl/pull/327), [#331](https://github.com/keroway/obsidian-tdsl/pull/331), [#334](https://github.com/keroway/obsidian-tdsl/pull/334), [#337](https://github.com/keroway/obsidian-tdsl/pull/337))
- **Theme** — an explicit `theme` directive is reflected in the inline preview and the fullscreen view ([#398](https://github.com/keroway/obsidian-tdsl/pull/398), [#400](https://github.com/keroway/obsidian-tdsl/pull/400))
- **Export** — Copy SVG, PNG/SVG save and standalone HTML now include theme/structure styles, event hit-area and item-label rules, and accessibility fixes ([#375](https://github.com/keroway/obsidian-tdsl/pull/375), [#381](https://github.com/keroway/obsidian-tdsl/pull/381), [#387](https://github.com/keroway/obsidian-tdsl/pull/387), [#389](https://github.com/keroway/obsidian-tdsl/pull/389), [#392](https://github.com/keroway/obsidian-tdsl/pull/392))
- **Accessibility** — SVG root uses `role="group"`, and the extracted timeline title (including multi-line and escaped quotes) replaces the generic `aria-label` ([#315](https://github.com/keroway/obsidian-tdsl/pull/315), [#357](https://github.com/keroway/obsidian-tdsl/pull/357), [#371](https://github.com/keroway/obsidian-tdsl/pull/371), [#377](https://github.com/keroway/obsidian-tdsl/pull/377))
- **Tooltips** — keyboard focus shows item tooltips, Escape closes them, the pointer can move into the tooltip body, and state/listeners are scoped and released per wrapper ([#344](https://github.com/keroway/obsidian-tdsl/pull/344), [#350](https://github.com/keroway/obsidian-tdsl/pull/350), [#361](https://github.com/keroway/obsidian-tdsl/pull/361), [#365](https://github.com/keroway/obsidian-tdsl/pull/365), [#367](https://github.com/keroway/obsidian-tdsl/pull/367), [#373](https://github.com/keroway/obsidian-tdsl/pull/373))
- **Pan/zoom** — no `NaN` viewBox for zero-size SVGs, no zoom on `deltaY: 0`, drag state released after pointer-capture loss, and no grab cursor / `touch-action: none` when disabled ([#313](https://github.com/keroway/obsidian-tdsl/pull/313), [#318](https://github.com/keroway/obsidian-tdsl/pull/318), [#329](https://github.com/keroway/obsidian-tdsl/pull/329), [#359](https://github.com/keroway/obsidian-tdsl/pull/359))
- **Editor** — multi-line strings are highlighted through the closing quote, and `tdsl` blocks inside quotes/callouts are highlighted ([#335](https://github.com/keroway/obsidian-tdsl/pull/335), [#406](https://github.com/keroway/obsidian-tdsl/pull/406))
- **Settings** — saved settings are validated on load and invalid fields fall back to defaults ([#404](https://github.com/keroway/obsidian-tdsl/pull/404))
- **Misc** — rendering is aborted for previews destroyed while WASM initialises; the template command puts the fence on its own line when inserting mid-line ([#309](https://github.com/keroway/obsidian-tdsl/pull/309), [#379](https://github.com/keroway/obsidian-tdsl/pull/379))

### Changed

- **Dependencies** — `@keroway/tdsl-wasm` updated to v2 (resolved 2.1.0) ([#323](https://github.com/keroway/obsidian-tdsl/pull/323)); `source-map-js` raised to 1.2.2 for GHSA-68fv-2mgg-jv7q ([#298](https://github.com/keroway/obsidian-tdsl/pull/298))

## [1.1.0] - 2026-10-04

### Added

- **Vault-wide display defaults** — settings can set default orientation and whether to show the table or legend; per-block directives still take precedence ([#133](https://github.com/keroway/obsidian-tdsl/pull/133))
- **Syntax-reference link for errors** — error displays link to the online grammar reference ([#136](https://github.com/keroway/obsidian-tdsl/pull/136))
- **Timeline-template command** — `Insert timeline template` inserts one of four starter timelines (history, project, biography, or reading log) at the cursor ([#137](https://github.com/keroway/obsidian-tdsl/pull/137))
- **Lint-fix command** — `Fix lint issues in current tdsl block` applies fixable lint corrections without creating an undo entry when there is nothing to change ([#138](https://github.com/keroway/obsidian-tdsl/pull/138))
- **Clickable diagnostic locations** — click or keyboard-activate `Line N` in error, warning, info, or lint output to move to that line in the active note ([#139](https://github.com/keroway/obsidian-tdsl/pull/139))
- **`layout_style` directive** — `//! layout_style: ...` and a matching Default layout style setting choose the lane-layout algorithm ([#150](https://github.com/keroway/obsidian-tdsl/pull/150))
- **Pan and zoom** — inline previews and the fullscreen modal support pan/zoom, coexisting with `scale: fit` and horizontal-scroll display ([#178](https://github.com/keroway/obsidian-tdsl/pull/178), [#179](https://github.com/keroway/obsidian-tdsl/pull/179), [#180](https://github.com/keroway/obsidian-tdsl/pull/180))
- **CodeMirror 6 syntax highlighting** — `tdsl` code blocks are colour-highlighted in the editor, matching the active Obsidian theme's colours ([#181](https://github.com/keroway/obsidian-tdsl/pull/181), [#182](https://github.com/keroway/obsidian-tdsl/pull/182))
- **Hover tooltips** — `data-tdsl-tooltip` on rendered SVG elements shows note/link tooltips on hover ([#164](https://github.com/keroway/obsidian-tdsl/pull/164))
- **Theme-mapped SVG colours** — internal SVG structural colours are mapped to Obsidian CSS variables ([#165](https://github.com/keroway/obsidian-tdsl/pull/165))
- **Large-diagram confirmation** — rendering a very large Timeline DSL diagram asks for confirmation before drawing it ([#167](https://github.com/keroway/obsidian-tdsl/pull/167))
- **Export toolbar** — Copy SVG, copy PNG to clipboard, copy standalone HTML, and save the render result as a vault image file are available from the preview toolbar ([#160](https://github.com/keroway/obsidian-tdsl/pull/160), [#166](https://github.com/keroway/obsidian-tdsl/pull/166), [#161](https://github.com/keroway/obsidian-tdsl/pull/161), [#169](https://github.com/keroway/obsidian-tdsl/pull/169))
- **Rendering cache and idle lint** — repeated renders of an unchanged `tdsl` block reuse the cached SVG and diagnostics, and linting is deferred until the editor is idle ([#158](https://github.com/keroway/obsidian-tdsl/pull/158), [#159](https://github.com/keroway/obsidian-tdsl/pull/159))

### Changed

- **Mobile claim tone-down** — README no longer asserts the plugin "works" on mobile; `isDesktopOnly: false` means it is not blocked from running on Obsidian Mobile, but this has not been extensively verified on iOS/Android devices or emulators ([#92](https://github.com/keroway/obsidian-tdsl/pull/92))
- **Settings and directive documentation** — README now accurately says settings re-render open previews immediately and documents `lane_height` / Default lane height ([#129](https://github.com/keroway/obsidian-tdsl/pull/129))
- **Shipped DSL documentation** — README documents hour/minute/second units, datetime UTC offsets, `now`, and `note` / `link` / `color` properties ([#132](https://github.com/keroway/obsidian-tdsl/pull/132))
- **Settings input responsiveness** — Default scale and lane-height edits wait briefly for typing to stop before saving and re-rendering previews ([#91](https://github.com/keroway/obsidian-tdsl/pull/91))
- **Print/PDF and forced-colors presentation** — printed timelines fit page width and omit editing-only notices; forced-colors mode preserves lane distinctions ([#140](https://github.com/keroway/obsidian-tdsl/pull/140))
- **Node toolchain upgraded to 26** ([#162](https://github.com/keroway/obsidian-tdsl/pull/162))
- **README documentation refreshed** — documents the full command list, `id`/`origin`/`source`/`calendar`, and the pan/zoom and export toolbar features ([#149](https://github.com/keroway/obsidian-tdsl/pull/149), [#199](https://github.com/keroway/obsidian-tdsl/pull/199))

### Fixed

- **Nested timeline formatting** — the format command finds `tdsl` fences inside callouts and indented lists ([#87](https://github.com/keroway/obsidian-tdsl/pull/87))
- **English plugin UI** — remaining settings, command, and notice strings are translated from Japanese ([#88](https://github.com/keroway/obsidian-tdsl/pull/88))
- **Invalid default-setting feedback** — invalid scale or lane-height input now explains the fallback and restores the displayed saved value ([#89](https://github.com/keroway/obsidian-tdsl/pull/89))
- **Default scale entry** — typing `fit` is no longer rejected while the value is incomplete; invalid values are corrected after editing stops ([#123](https://github.com/keroway/obsidian-tdsl/pull/123))
- **Default lane height `0`** — `0` is accepted as the documented renderer-default value instead of showing an erroneous validation notice ([#124](https://github.com/keroway/obsidian-tdsl/pull/124))
- **Pending settings saves** — closing the settings tab saves pending edits, while unloading the plugin cancels them to prevent post-unload work ([#125](https://github.com/keroway/obsidian-tdsl/pull/125))
- **Format command fence compatibility** — formatting recognizes tilde fences, variable-length backtick fences, and `tdsl` info strings with extra arguments ([#126](https://github.com/keroway/obsidian-tdsl/pull/126))
- **Timeline SVG accessibility** — assistive technologies can access labelled timeline items instead of having them hidden by the root SVG image role ([#127](https://github.com/keroway/obsidian-tdsl/pull/127))
- **Swallowed lint/check errors** — `showLintIssues` and invalid-JSON responses from `check_source()` / `lint_source()` now surface errors instead of being caught and silently ignored ([#210](https://github.com/keroway/obsidian-tdsl/pull/210), [#213](https://github.com/keroway/obsidian-tdsl/pull/213))
- **Fullscreen zoom reset** — resetting zoom in the fullscreen modal no longer sticks to the inline view's already-zoomed viewBox ([#239](https://github.com/keroway/obsidian-tdsl/pull/239))
- **Fullscreen tooltips** — note/link tooltips on timeline items are no longer lost when entering fullscreen ([#240](https://github.com/keroway/obsidian-tdsl/pull/240))
- **Tooltip position after horizontal scroll** — the tooltip no longer drifts out of place after scrolling the preview horizontally ([#245](https://github.com/keroway/obsidian-tdsl/pull/245))
- **Fullscreen zoom center** — zooming in fullscreen no longer drifts off-center when the display area and viewBox aspect ratios differ ([#246](https://github.com/keroway/obsidian-tdsl/pull/246))
- **Nested-fence prefix round-trip** — format and lint fix strip the callout/list-indent prefix before parsing a nested `tdsl` block's body and restore it on every transformed line, instead of feeding the prefix to the parser or losing the indentation ([#252](https://github.com/keroway/obsidian-tdsl/pull/252))
- **`THIRD-PARTY-NOTICES.md` version drift** — the recorded `@keroway/tdsl-wasm` version now matches the actual dependency in `package.json` ([#257](https://github.com/keroway/obsidian-tdsl/issues/257))

## [1.0.0] - 2026-07-11

### Changed

- **BREAKING: plugin id renamed** — `obsidian-tdsl` → `timeline-dsl` in `manifest.json`. The plugin folder in the vault must be renamed to `.obsidian/plugins/timeline-dsl/`; settings stored under the old id are not migrated
- **Settings apply immediately** — changing a default in the settings tab re-renders every open Markdown preview instead of requiring the note to be reopened
- **Renderer bumped to `@keroway/tdsl-wasm` 1.23.0** — adds the `legend` directive and the render options the plugin now passes through
- **Biome replaces ESLint** — lint and format are unified on Biome (`biome.json`), matching the workspace toolchain
- **Docs follow the current DSL grammar** — README rendering-option and syntax sections were rewritten against the shipped compiler

### Added

- **Settings tab defaults** — vault-wide defaults for theme / grid / scale / event labels, plus a Default lane height field
- **`//! scale: fit`** — shrinks the timeline to the note width instead of scrolling horizontally
- **`//! lane_height: N`** — vertical pixels per lane, with a matching settings default
- **`//! legend: on`** — renders a static legend panel showing lane and tag colours
- **Non-blocking diagnostics** — `warning` / `info` results are surfaced alongside the rendered diagram rather than replacing it
- **Lint display** — `lint_source()` results are shown under the diagram
- **Format command** — formats the `tdsl` block under the cursor
- **Theme-aware lane colours** — `--tdsl-lane-N` CSS variables let Obsidian themes override the palette
- **Accessibility attributes** — the inserted root `<svg>` carries a role and `aria-label`
- **Release automation** — a GitHub Release workflow attaches the `main.js` / `manifest.json` / `styles.css` distribution set, and `version-bump.mjs` keeps the three version files in sync
- **Unit test base** — Vitest covers the pure helpers in `src/utils.ts` and the preview re-render helper
- **Repository docs** — Issue / PR templates, `SECURITY.md` upstream-dependency section, and third-party licence attribution for `@keroway/tdsl-wasm`
- **README screenshots** — light and dark preview images

### Fixed

- **`table` directive was ignored** on the SVG render path
- **Concurrent WASM initialization** could run `init()` twice when several blocks rendered at once
- **Format command** no longer acts when the cursor is outside a `tdsl` block

## [0.1.0] - 2026-05-31

### Added

- **SVG timeline preview** — `tdsl` fenced code blocks are rendered as SVG in Obsidian's live preview and reading view
- **WASM renderer** — `@keroway/tdsl-wasm` is bundled inline via esbuild binary loader; no `fetch` or external network requests at render time
- **Inline syntax error display** — Parse and semantic errors from `check_source()` are shown with line/column numbers inside the note
- **Dark mode support** — `styles.css` uses `body.theme-dark` to apply Catppuccin-style dark colours to the SVG output (backgrounds, axis, labels, spans, events)
- **XSS-safe SVG insertion** — SVG strings are parsed with `DOMParser` and inserted via `document.adoptNode`; `innerHTML` is never used on untrusted SVG
- **Wikidata limitation notice** — If the source contains `import wikidata`, a notice is displayed explaining that Wikidata imports are not executed inside Obsidian; only static items are rendered
- **Mobile-enabled** — `isDesktopOnly: false` in `manifest.json`, so the plugin is not blocked from running on Obsidian Mobile (not extensively verified on-device; see Unreleased)
- **CI workflow** — GitHub Actions runs ESLint → `tsc --noEmit` → esbuild → verifies `main.js` is produced on every push and pull request to `main`

[Unreleased]: https://github.com/keroway/obsidian-tdsl/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/keroway/obsidian-tdsl/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/keroway/obsidian-tdsl/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/keroway/obsidian-tdsl/compare/v0.1.0...v1.0.0
[0.1.0]: https://github.com/keroway/obsidian-tdsl/releases/tag/v0.1.0
