# Contributing to obsidian-tdsl

Thank you for your interest in contributing!

## Requirements

| Tool | Version |
|---|---|
| Node.js | 26 |
| pnpm | 11 (pinned via `mise.toml` / `packageManager`) |

## Setup

```sh
git clone https://github.com/keroway/obsidian-tdsl.git
cd obsidian-tdsl
pnpm install --frozen-lockfile
```

## Development workflow

```sh
pnpm run dev           # watch mode — rebuilds main.js on every save
pnpm run build         # one-shot production build
pnpm test              # Vitest unit tests
pnpm run lint          # Biome lint
pnpm run format:check  # Biome formatter check
pnpm run typecheck     # TypeScript type-check without emitting files
just typos             # Spell-check with typos (requires the typos CLI: brew install typos-cli / cargo install typos-cli)
```

Typo exclusions (e.g. proper nouns) are configured in `_typos.toml`. To verify the
checker actually catches typos and applies exclusions (the misspelling below is
split across two strings so this file itself doesn't trip the check):

```sh
printf '%s handel\n' "h""te" > /tmp/typos-check.txt
typos /tmp/typos-check.txt   # non-zero exit, flags the misspelling but not "handel"
rm /tmp/typos-check.txt
```

### Testing in Obsidian

1. Run `pnpm run build` (or keep `pnpm run dev` running in a terminal)
2. Copy `main.js`, `manifest.json`, and `styles.css` into your test vault:

   ```sh
   cp main.js manifest.json styles.css <vault>/.obsidian/plugins/timeline-dsl/
   ```

3. In Obsidian: **Settings → Community plugins** → reload or toggle the plugin

## Architecture overview

The plugin entry point is `src/main.ts`. It wires Obsidian's plugin API to the Timeline DSL renderer:

- registers the `tdsl` Markdown code-block processor
- defines the preview renderer and XSS-safe SVG insertion path
- exposes the settings tab and re-renders open Markdown previews after settings changes
- registers three commands: format the current `tdsl` fenced block, fix lint issues in it, and
  insert a timeline template
- registers the export toolbar (PNG/SVG/HTML), pan/zoom, and the CodeMirror 6 syntax highlighting
  extension
- wires the render cache and idle scheduler for cached, deferred rendering/linting

Small, testable helpers live beside it:

- `src/utils.ts` — pure directive parsing, settings resolution, diagnostics, and lint formatting helpers
- `src/fence.ts` — fenced-code-block detection for the format command
- `src/wasm-init.ts` — single-flight WASM initialization guard
- `src/obsidian-rerender.ts` — structural wrapper around Obsidian's preview re-render hook
- `src/clipboard.ts` — clipboard copy for SVG/text output
- `src/editor-highlight.ts` — CodeMirror 6 extension mapping `tdsl-language.ts` tokens to CSS classes
- `src/idle-scheduler.ts` — defers non-critical work via `requestIdleCallback` with a timer fallback
- `src/pan-zoom.ts` — pan/zoom for the rendered preview SVG (viewBox manipulation, scale clamping)
- `src/png-export.ts` — rasterizes an SVG string to PNG via Canvas
- `src/render-cache.ts` — LRU cache of recent render results (SVG + diagnostics) and its key generation
- `src/render-options.ts` — assignment rules from `ResolvedRender` to `JsRenderOptions` (unresolved
  fields are left unset so the renderer default applies; frees the instance if a setter throws)
- `src/svg-accessibility.ts` — rules for attaching role/aria-label/`<title>` to the root of a
  rendered SVG
- `src/standalone-html.ts` — overrides theme resolution for HTML export (the preview's `auto` theme
  is unavailable outside the vault)
- `src/tdsl-keywords.ts` — keyword list manually ported from the timeline-dsl repository's
  keywords.json (upstream changes are followed by hand)
- `src/tdsl-language.ts` — lexer manually ported from the timeline-dsl repository's CodeMirror
  StreamLanguage implementation
- `src/templates.ts` — starter `.tdsl` snippets offered by the "Insert timeline template" command

All heavy processing — DSL parsing, semantic analysis, linting, formatting, SVG rendering, and standalone HTML rendering — is delegated to the [`@keroway/tdsl-wasm`](https://www.npmjs.com/package/@keroway/tdsl-wasm) package, which is the WASM build of the [keroway/timeline-dsl](https://github.com/keroway/timeline-dsl) Rust compiler.

The WASM binary is inlined at build time by esbuild (`loader: { '.wasm': 'binary' }`), so the final `main.js` contains everything and makes no network requests at runtime.

Key functions used from `@keroway/tdsl-wasm`:

- `init(wasmBinary)` — initialises the WASM module (guarded by `ensureWasm()`)
- `check_source(source)` — returns diagnostic JSON (`{ severity, message, line, col }[]`)
- `lint_source(source)` — returns lint issue JSON for non-blocking warnings
- `format_source(source)` — formats the current `tdsl` block for the editor command
- `render_svg_from_source_with_options(source, scale, options)` — renders the timeline SVG
- `render_html_from_source_with_options(source, options)` — renders the HTML document for the **Copy standalone HTML** export

## CI

The `.github/workflows/ci.yml` workflow runs on every push and pull request to `main`, and on a weekly schedule that runs only the audit. For pushes and pull requests it first classifies the changed files, then runs only the jobs that can be affected, out of `test`, `lint`, `typecheck`, `build`, `audit`, and `typos`.

The mapping from paths to jobs lives in [`scripts/classify-changes.sh`](scripts/classify-changes.sh), which is the source of truth; `src/classify-changes.test.ts` pins its behaviour. Keep these rules in mind:

- A path the script does not recognise runs all six jobs, so a new kind of file is never skipped silently.
- Some files outside `src/` are read by tests and therefore run `test` (for example `manifest.json`, `styles.css`, and `SECURITY.md`).
- Most other documentation changes run only `typos`, which does not set up Node or install dependencies.

The individual checks are `pnpm run test:coverage` (enforces the coverage thresholds in `vitest.config.ts`), `pnpm run format:check`, `pnpm run lint`, `pnpm run typecheck`, `pnpm run build`, `pnpm audit --audit-level high`, and the `crate-ci/typos` spell check; the build job also verifies that `main.js` is produced. The jobs retain their existing names, so repository required-check rules continue to work. All checks selected for a change must pass before merging.

## Commit conventions

This project uses [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add <feature>
fix: fix <bug>
chore: <tooling/scaffolding change>
docs: update documentation
refactor: refactor without behaviour change
style: formatting only
```

## Upstream dependencies

This plugin tracks `@keroway/tdsl-wasm` releases. When a new version of [keroway/timeline-dsl](https://github.com/keroway/timeline-dsl) is published to npm, update `package.json` and test that the new DSL syntax works correctly in Obsidian.

The `obsidian` dev dependency is pinned to the API typings version used for local and CI verification. Update it intentionally with `pnpm add --save-dev --save-exact obsidian@<version>`, then run the full verification suite and smoke-test the plugin in Obsidian.
