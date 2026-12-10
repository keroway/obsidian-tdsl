import {
	buildAxisTickRule,
	buildEventLabelRule,
	buildExternalLabelRule,
	buildLaneVarsRule,
	buildLegendRule,
	buildPageChromeRule,
	buildTableRule,
} from "./export-styles";
import type { ResolvedRender } from "./utils";

/**
 * Resolves the renderer theme for a standalone HTML export.
 *
 * The preview's `auto` theme is implemented by Obsidian host CSS, which is
 * unavailable outside the vault. Exports therefore always pass a concrete
 * renderer theme; explicit directive/settings themes keep precedence.
 */
export function resolveStandaloneHtmlRender(
	render: ResolvedRender,
	isDark: boolean,
): ResolvedRender {
	return {
		...render,
		theme: render.theme ?? (isDark ? "dark" : "default"),
	};
}

/** Collects fallback reasons from the embed helpers (#481). */
export function createFallbackCollector(): {
	onFallback: (reason: string) => void;
	summary: () => string | null;
} {
	const reasons: string[] = [];
	return {
		onFallback: (reason) => {
			reasons.push(reason);
		},
		summary: () => (reasons.length > 0 ? reasons.join("; ") : null),
	};
}

/**
 * Appends the theme-aware event-label colour rule (#416) and lane colour
 * variables (#428) to the page's `<head>`. The HTML API output keeps
 * `.tdsl-event-label{fill:#333}` and light lane colours on a dark page
 * otherwise. Returns `html` unchanged when it has no `</head>`, after calling
 * `onFallback` so the caller can surface the degradation (#481).
 */
export function embedEventLabelStyle(
	html: string,
	theme: string | undefined,
	onFallback?: (reason: string) => void,
): string {
	const at = html.indexOf("</head>");
	if (at < 0) {
		onFallback?.("standalone HTML has no </head>; theme CSS was not applied");
		return html;
	}
	const css = [
		buildLaneVarsRule(theme),
		buildAxisTickRule(theme),
		buildExternalLabelRule(theme),
		buildEventLabelRule(theme),
		buildPageChromeRule(theme),
		buildTableRule(theme),
		buildLegendRule(theme),
	]
		.filter((rule) => rule !== "")
		.join("\n");
	return `${html.slice(0, at)}<style>${css}</style>${html.slice(at)}`;
}

/**
 * Swaps the SVG embedded in a WASM-generated standalone HTML document for
 * `svg`.
 *
 * `render_html_from_source_with_options` has no `scale` parameter, so the
 * document always embeds the auto-scaled diagram. Rendering the SVG separately
 * with the resolved scale and substituting it keeps the WASM page template
 * (theme CSS, title) while honouring Default scale / `//! scale:`.
 *
 * Returns `html` unchanged when it holds no `<svg>` element, so a template
 * change upstream degrades to the old behaviour instead of corrupting output.
 * `onFallback` is called in that case so the caller can surface it (#481).
 */
export function replaceEmbeddedSvg(
	html: string,
	svg: string,
	onFallback?: (reason: string) => void,
): string {
	const start = html.indexOf("<svg");
	const end = html.lastIndexOf("</svg>");
	if (start < 0 || end < start) {
		onFallback?.("standalone HTML has no <svg>; scale was not applied");
		return html;
	}
	return html.slice(0, start) + svg.trim() + html.slice(end + "</svg>".length);
}
