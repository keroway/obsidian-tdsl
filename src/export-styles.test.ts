// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildExportStyles, embedExportStyles } from "./export-styles";
import { embedEventLabelStyle, replaceEmbeddedSvg } from "./standalone-html";

const SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>.a{}</style><line class="tdsl-axis-baseline" x1="0" x2="10"/></svg>';

describe("buildExportStyles", () => {
	it("paints the structural classes the renderer leaves unpainted", () => {
		const css = buildExportStyles("default");
		expect(css).toContain(".tdsl-axis-baseline{stroke:");
		expect(css).toContain(".tdsl-lane-band-even{fill:");
		expect(css).toContain(".tdsl-lane-band-odd{fill:");
	});

	it("hides event hit areas and styles item labels in every theme", () => {
		for (const theme of ["default", "dark", "print", undefined]) {
			const css = buildExportStyles(theme);
			expect(css).toContain(".tdsl-event-hit{fill:transparent}");
			expect(css).toContain(".tdsl-item-label{fill:#fff;");
		}
	});

	it("paints external item labels with the theme text colour, not white (#439)", () => {
		const expected: Record<string, string> = {
			default: "#222222",
			dark: "#dadada",
			pastel: "#3a342d",
			print: "#000000",
		};
		const preview = readFileSync("styles.css", "utf8");
		for (const [theme, hex] of Object.entries(expected)) {
			expect(buildExportStyles(theme)).toContain(
				`.tdsl-item-label.tdsl-item-label-external{fill:${hex}}`,
			);
			if (theme !== "default") {
				const block = preview.slice(
					preview.indexOf(
						`.tdsl-preview[data-tdsl-theme="${theme}"] .tdsl-item-label-external`,
					),
				);
				expect(block).toContain(`fill: ${hex};`);
			}
		}
		expect(preview).toContain(
			".tdsl-preview .tdsl-item-label.tdsl-item-label-external",
		);
		expect(preview).toContain(
			".tdsl-preview[data-tdsl-theme] .tdsl-item-label-external",
		);
	});

	it("draws now-ended items dashed in export and preview CSS (#410)", () => {
		const preview = readFileSync("styles.css", "utf8");
		for (const theme of ["default", "dark"]) {
			const css = buildExportStyles(theme);
			expect(css).toContain(".tdsl-item-open-ended .tdsl-span");
			expect(css).toContain(".tdsl-item-open-ended .tdsl-event-range");
			expect(css).toContain("stroke-dasharray:4 2");
		}
		expect(preview).toContain(".tdsl-item-open-ended .tdsl-span");
		expect(preview).toContain(".tdsl-item-open-ended .tdsl-event-range");
		expect(preview).toContain("stroke-dasharray: 4 2");
	});

	it("differs between dark and other themes", () => {
		expect(buildExportStyles("dark")).not.toBe(buildExportStyles("default"));
		expect(buildExportStyles(undefined)).toBe(buildExportStyles("default"));
	});

	it("gives print and pastel their own palettes (#433)", () => {
		const styles = ["default", "dark", "print", "pastel"].map((t) =>
			buildExportStyles(t),
		);
		expect(new Set(styles).size).toBe(4);
	});

	it("embeds distinct SVG for print / pastel / default (#433)", () => {
		const svg = '<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>';
		const out = ["default", "print", "pastel"].map((t) =>
			embedExportStyles(svg, t),
		);
		expect(new Set(out).size).toBe(3);
	});

	it("mirrors print / pastel palettes in the preview CSS (#433)", () => {
		const css = readFileSync("styles.css", "utf8");
		for (const theme of ["print", "pastel"]) {
			const block = css.slice(css.indexOf(`[data-tdsl-theme="${theme}"]`));
			for (const hex of [
				...buildExportStyles(theme).matchAll(/#[0-9a-f]{6}\b/g),
			]) {
				expect(block).toContain(hex[0]);
			}
		}
	});
});

describe("preview explicit-theme CSS (#397)", () => {
	const css = readFileSync("styles.css", "utf8");
	const hexes = (theme: string) =>
		[...buildExportStyles(theme).matchAll(/#[0-9a-f]{6}\b/g)].map((m) => m[0]);

	it("carries every literal palette colour of the export styles", () => {
		for (const hex of [...hexes("default"), ...hexes("dark")]) {
			expect(css).toContain(hex);
		}
	});

	it("scopes dark colours to data-tdsl-theme=dark", () => {
		const darkBlock = css.slice(css.indexOf('[data-tdsl-theme="dark"]'));
		for (const hex of hexes("dark")) expect(darkBlock).toContain(hex);
	});
});

describe("preview lane variables reach the SVG root (#412)", () => {
	const css = readFileSync("styles.css", "utf8");

	it("defines lane variables on .tdsl-root for light and dark", () => {
		const blockFor = (selector: string) => {
			const start = css.indexOf(`${selector} {`);
			expect(start).toBeGreaterThan(-1);
			return css.slice(start, css.indexOf("}", start));
		};
		const light = blockFor(".tdsl-preview,\n.tdsl-preview .tdsl-root");
		const dark = blockFor(
			".theme-dark .tdsl-preview,\n.theme-dark .tdsl-preview .tdsl-root",
		);
		expect(light).toContain("--tdsl-lane-0: #4682b4");
		expect(dark).toContain("--tdsl-lane-0: #5ba3d8");
	});
});

describe("explicit theme lanes beat the Obsidian colour scheme (#437)", () => {
	const css = readFileSync("styles.css", "utf8");
	const laneOf = (scheme: string, theme: string): string => {
		document.head.innerHTML = "";
		const style = document.createElement("style");
		style.textContent = css;
		document.head.appendChild(style);
		document.body.className = scheme;
		document.body.innerHTML = `<div class="tdsl-preview" data-tdsl-theme="${theme}"><svg class="tdsl-root"></svg></div>`;
		const svg = document.querySelector("svg.tdsl-root");
		if (!svg) throw new Error("svg not found");
		return getComputedStyle(svg).getPropertyValue("--tdsl-lane-0").trim();
	};

	it.each([
		["theme-light", "dark", "#5ba3d8"],
		["theme-dark", "default", "#4682b4"],
		["theme-dark", "dark", "#5ba3d8"],
		["theme-light", "default", "#4682b4"],
	])("%s + %s => %s", (scheme, theme, expected) => {
		expect(laneOf(scheme, theme)).toBe(expected);
		const exported = buildExportStyles(theme).match(
			/--tdsl-lane-0:(#[0-9a-f]{6})/,
		);
		expect(exported?.[1]).toBe(expected);
	});

	it("auto still follows the colour scheme", () => {
		expect(laneOf("theme-dark", "auto")).toBe("#5ba3d8");
		expect(laneOf("theme-light", "auto")).toBe("#4682b4");
	});
});

describe("export lane variables follow the theme (#418)", () => {
	const css = readFileSync("styles.css", "utf8");
	const upstream =
		'<svg xmlns="http://www.w3.org/2000/svg" class="tdsl-root"><style>:where(.tdsl-root){--tdsl-lane-0:#4682B4}</style></svg>';

	it("emits themed --tdsl-lane-N on the root, before the renderer style", () => {
		expect(buildExportStyles("dark")).toContain(
			"svg.tdsl-root{--tdsl-lane-0:#5ba3d8;--tdsl-lane-1:#f0983a;",
		);
		expect(buildExportStyles("default")).toContain(
			"svg.tdsl-root{--tdsl-lane-0:#4682b4;--tdsl-lane-1:#e67e22;",
		);
		const out = embedExportStyles(upstream, "dark");
		expect(out.indexOf("--tdsl-lane-0:#5ba3d8")).toBeLessThan(
			out.indexOf(":where(.tdsl-root)"),
		);
	});

	it("matches the preview lane palette in styles.css", () => {
		for (const theme of ["default", "dark"]) {
			const vars = [
				...buildExportStyles(theme).matchAll(/--tdsl-lane-\d:#[0-9a-f]{6}/g),
			];
			expect(vars).toHaveLength(8);
			for (const [v] of vars) {
				expect(css).toContain(v.replace(":", ": "));
			}
		}
	});
});

describe("event label colour follows the theme (#413)", () => {
	const upstream =
		'<svg xmlns="http://www.w3.org/2000/svg"><style>.tdsl-event-label{fill:#333}</style><text class="tdsl-event-label">x</text></svg>';

	it("emits a rule that outranks the renderer's later .tdsl-event-label", () => {
		expect(buildExportStyles("dark")).toContain(
			"svg .tdsl-event-label{fill:#dadada}",
		);
		expect(buildExportStyles("default")).toContain(
			"svg .tdsl-event-label{fill:#222222}",
		);
		// Embedded before the upstream <style>, which therefore comes last.
		const out = embedExportStyles(upstream, "dark");
		expect(out.indexOf("svg .tdsl-event-label")).toBeLessThan(
			out.indexOf(".tdsl-event-label{fill:#333}"),
		);
	});

	it("styles the preview for explicit and variable themes", () => {
		const css = readFileSync("styles.css", "utf8");
		expect(css).toContain(".tdsl-preview .tdsl-event-label {");
		expect(css).toContain(
			'.tdsl-preview[data-tdsl-theme="dark"] .tdsl-event-label',
		);
		expect(css).toContain(".tdsl-preview[data-tdsl-theme] .tdsl-event-label");
	});
});

describe("axis day label colour beats the renderer's own CSS (#450)", () => {
	const source =
		'timeline "T" { unit day; range 2026-01-01..2026-02-05; } lane "A" as a {} span a 2026-01-01..2026-01-02 "X" {};';

	const cases = [
		["default", "#8a8d93"],
		["dark", "#7a7a7a"],
		["print", "#555555"],
		["pastel", "#968c80"],
	] as const;

	it.each(cases)(
		"%s theme paints day labels %s in real WASM output",
		async (theme, color) => {
			const wasm = await import("@keroway/tdsl-wasm");
			wasm.initSync({
				module: readFileSync(
					"node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm",
				),
			});
			const opts = new wasm.JsRenderOptions();
			opts.theme = theme;
			const svg = wasm.render_svg_from_source_with_options(source, 36525, opts);
			const out = embedExportStyles(svg, theme);
			const doc = new DOMParser().parseFromString(out, "image/svg+xml");
			document.body.appendChild(document.adoptNode(doc.documentElement));
			const label = document.querySelector(".tdsl-axis-day-text");
			expect(label).not.toBeNull();
			expect(getComputedStyle(label as Element).fill).toBe(color);
			document.body.replaceChildren();
		},
	);
});

describe("group-bands backgrounds are painted (#636)", () => {
	const source =
		'timeline "T" { unit year; range 1..10; } group "G" { lane "A" as a {} } group "H" { lane "B" as b {} } span a 1..2 "X" {}; span b 3..4 "Y" {};';
	const css = readFileSync("styles.css", "utf8");

	const render = async (theme: string) => {
		const wasm = await import("@keroway/tdsl-wasm");
		wasm.initSync({
			module: readFileSync("node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm"),
		});
		const opts = new wasm.JsRenderOptions();
		opts.theme = theme;
		opts.layout_style = "group-bands";
		return wasm.render_svg_from_source_with_options(source, 0, opts);
	};

	const fills = () =>
		["even", "odd"].map((parity) => {
			const band = document.querySelector(`.tdsl-group-band-${parity}`);
			expect(band).not.toBeNull();
			return getComputedStyle(band as Element).fill;
		});

	const mount = (svg: string) => {
		const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
		return document.adoptNode(doc.documentElement);
	};

	it("draws the bands behind the items, so an opaque fill hides nothing", async () => {
		const svg = mount(await render("default"));
		const bands = [...svg.querySelectorAll("[class^='tdsl-group-band-']")];
		const item = svg.querySelector(".tdsl-span");
		expect(bands).toHaveLength(2);
		expect(item).not.toBeNull();
		for (const band of bands) {
			expect(
				band.compareDocumentPosition(item as Element) &
					Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
		}
	});

	const cases = [
		["default", "#ffffff", "#f5f6f8"],
		["dark", "#1e1e1e", "#262626"],
		["pastel", "#fffaf3", "#f7efe4"],
		["print", "#ffffff", "#ffffff"],
	] as const;

	it.each(cases)("%s export paints both bands", async (theme, even, odd) => {
		document.head.innerHTML = "";
		document.body.replaceChildren(
			mount(embedExportStyles(await render(theme), theme)),
		);
		expect(fills()).toEqual([even, odd]);
		document.body.replaceChildren();
	});

	const preview = async (theme: string) => {
		document.head.innerHTML = "";
		const style = document.createElement("style");
		style.textContent = css;
		document.head.appendChild(style);
		const host = document.createElement("div");
		host.className = "tdsl-preview";
		if (theme !== "auto") host.setAttribute("data-tdsl-theme", theme);
		host.appendChild(mount(await render(theme)));
		document.body.replaceChildren(host);
		return host;
	};

	it.each(cases)("%s preview paints both bands", async (theme, even, odd) => {
		await preview(theme);
		expect(fills()).toEqual([even, odd]);
		document.head.innerHTML = "";
		document.body.replaceChildren();
	});

	it("auto preview follows the Obsidian background variables", async () => {
		const host = await preview("auto");
		host.style.setProperty("--background-primary", "#010203");
		host.style.setProperty("--background-secondary", "#040506");
		expect(fills()).toEqual(["#010203", "#040506"]);
		document.head.innerHTML = "";
		document.body.replaceChildren();
	});
});

describe("static legend follows the theme (#642)", () => {
	const source =
		'timeline "T" { unit year; range 0..10; } lane "A" as a {} span a 1..5 "X" {};';
	const css = readFileSync("styles.css", "utf8");
	const themes = [
		["default", "#ffffff", "#e3e5e8", "#222222"],
		["dark", "#1e1e1e", "#3f3f3f", "#dadada"],
		["pastel", "#fffaf3", "#e6dccd", "#3a342d"],
		["print", "#ffffff", "#9a9a9a", "#000000"],
	] as const;

	const load = async (theme: string) => {
		const wasm = await import("@keroway/tdsl-wasm");
		wasm.initSync({
			module: readFileSync("node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm"),
		});
		const opts = new wasm.JsRenderOptions();
		opts.theme = theme;
		opts.show_legend = true;
		return { wasm, opts };
	};
	const renderSvg = async (theme: string) => {
		const { wasm, opts } = await load(theme);
		return wasm.render_svg_from_source_with_options(source, 0, opts);
	};
	const mount = (svg: string) => {
		const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
		return document.adoptNode(doc.documentElement);
	};
	const styleOf = (part: string) => {
		const el = document.querySelector(`.tdsl-static-legend-${part}`);
		expect(el).not.toBeNull();
		return getComputedStyle(el as Element);
	};
	const colours = () => [
		styleOf("bg").fill,
		styleOf("bg").stroke,
		styleOf("title").fill,
		styleOf("item").fill,
	];
	const reset = () => {
		document.head.replaceChildren();
		document.body.replaceChildren();
	};
	const preview = async (theme: string) => {
		reset();
		const style = document.createElement("style");
		style.textContent = css;
		document.head.appendChild(style);
		const host = document.createElement("div");
		host.className = "tdsl-preview";
		if (theme !== "auto") host.setAttribute("data-tdsl-theme", theme);
		host.appendChild(mount(await renderSvg(theme)));
		document.body.replaceChildren(host);
		return host;
	};

	it.each(themes)("%s export", async (theme, bg, line, text) => {
		reset();
		const svg = await renderSvg(theme);
		document.body.replaceChildren(mount(embedExportStyles(svg, theme)));
		expect(colours()).toEqual([bg, line, text, text]);
		reset();
	});

	it.each(themes)("%s preview", async (theme, bg, line, text) => {
		await preview(theme);
		expect(colours()).toEqual([bg, line, text, text]);
		reset();
	});

	it("auto preview follows the Obsidian variables", async () => {
		const host = await preview("auto");
		host.style.setProperty("--background-primary", "#010203");
		host.style.setProperty("--background-modifier-border", "#040506");
		host.style.setProperty("--text-normal", "#070809");
		expect(colours()).toEqual(["#010203", "#040506", "#070809", "#070809"]);
		reset();
	});

	it.each(themes)("%s standalone HTML", async (theme, bg, line, text) => {
		reset();
		const { wasm, opts } = await load(theme);
		const html = embedEventLabelStyle(
			replaceEmbeddedSvg(
				wasm.render_html_from_source_with_options(source, opts),
				await renderSvg(theme),
			),
			theme,
		);
		// happy-dom's HTML parser drops the SVG children, so replay every
		// <style> in document order and mount the SVG as XML.
		for (const [, rules] of html.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
			const style = document.createElement("style");
			style.textContent = rules ?? "";
			document.head.appendChild(style);
		}
		const svg = mount(
			html.slice(html.indexOf("<svg"), html.lastIndexOf("</svg>") + 6),
		);
		for (const style of svg.querySelectorAll("style")) style.remove();
		document.body.replaceChildren(svg);
		expect(colours()).toEqual([bg, line, text, text]);
		reset();
	});
});

describe("axis tick lines are painted for every unit (#637)", () => {
	const css = readFileSync("styles.css", "utf8");
	const timeline = (unit: string, range: string) =>
		`timeline "T" { unit ${unit}; range ${range}; } lane "A" as a {}`;
	const units = [
		["month", timeline("month", "2026-01..2027-06"), 1200],
		["day", timeline("day", "2026-01-01..2026-02-05"), 36525],
		// Sub-day ticks only appear at large scales (pixels per year), not at 0.
		[
			"hour",
			timeline("hour", "2026-01-01T00:00:00..2026-01-02T00:00:00"),
			1_000_000,
		],
		[
			"minute",
			timeline("minute", "2026-01-01T00:00:00..2026-01-01T02:00:00"),
			1_000_000,
		],
		[
			"second",
			timeline("second", "2026-01-01T00:00:00..2026-01-01T00:02:00"),
			100_000_000,
		],
	] as const;
	const themes = [
		["default", "#e3e5e8"],
		["dark", "#3f3f3f"],
		["pastel", "#e6dccd"],
		["print", "#9a9a9a"],
	] as const;

	const load = async (theme: string) => {
		const wasm = await import("@keroway/tdsl-wasm");
		wasm.initSync({
			module: readFileSync("node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm"),
		});
		const opts = new wasm.JsRenderOptions();
		opts.theme = theme;
		return { wasm, opts };
	};
	const renderSvg = async (theme: string, source: string, scale: number) => {
		const { wasm, opts } = await load(theme);
		return wasm.render_svg_from_source_with_options(source, scale, opts);
	};
	const mount = (svg: string) => {
		const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
		return document.adoptNode(doc.documentElement);
	};
	/** Distinct computed strokes of the `unit` tick lines currently mounted. */
	const strokes = (unit: string) => {
		const ticks = [...document.querySelectorAll(`.tdsl-axis-${unit}-tick`)];
		expect(ticks.length).toBeGreaterThan(0);
		return [...new Set(ticks.map((tick) => getComputedStyle(tick).stroke))];
	};
	const reset = () => {
		document.head.replaceChildren();
		document.body.replaceChildren();
	};

	describe.each(units)("unit %s", (unit, source, scale) => {
		it.each(themes)("%s export", async (theme, line) => {
			reset();
			const svg = await renderSvg(theme, source, scale);
			document.body.replaceChildren(mount(embedExportStyles(svg, theme)));
			expect(strokes(unit)).toEqual([line]);
			reset();
		});

		const preview = async (theme: string) => {
			reset();
			const style = document.createElement("style");
			style.textContent = css;
			document.head.appendChild(style);
			const host = document.createElement("div");
			host.className = "tdsl-preview";
			if (theme !== "auto") host.setAttribute("data-tdsl-theme", theme);
			host.appendChild(mount(await renderSvg(theme, source, scale)));
			document.body.replaceChildren(host);
			return host;
		};

		it.each(themes)("%s preview", async (theme, line) => {
			await preview(theme);
			expect(strokes(unit)).toEqual([line]);
			reset();
		});

		it("auto preview follows the Obsidian border variable", async () => {
			const host = await preview("auto");
			host.style.setProperty("--background-modifier-border", "#010203");
			expect(strokes(unit)).toEqual(["#010203"]);
			reset();
		});

		it.each(themes)("%s standalone HTML", async (theme, line) => {
			reset();
			const { wasm, opts } = await load(theme);
			const html = embedEventLabelStyle(
				replaceEmbeddedSvg(
					wasm.render_html_from_source_with_options(source, opts),
					await renderSvg(theme, source, scale),
				),
				theme,
			);
			// happy-dom's HTML parser drops the SVG children, so replay every
			// <style> in document order and mount the SVG as XML.
			for (const [, text] of html.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
				const style = document.createElement("style");
				style.textContent = text ?? "";
				document.head.appendChild(style);
			}
			const svg = mount(
				html.slice(html.indexOf("<svg"), html.lastIndexOf("</svg>") + 6),
			);
			for (const style of svg.querySelectorAll("style")) style.remove();
			document.body.replaceChildren(svg);
			expect(strokes(unit)).toEqual([line]);
			reset();
		});
	});
});

describe("embedExportStyles", () => {
	it("prepends a <style> carrying the theme palette", () => {
		const out = embedExportStyles(SVG, "dark");
		const doc = new DOMParser().parseFromString(out, "image/svg+xml");
		const first = doc.documentElement.firstElementChild;
		expect(first?.tagName).toBe("style");
		expect(first?.textContent).toBe(buildExportStyles("dark"));
		expect(doc.querySelectorAll("style")).toHaveLength(2);
	});

	it("produces different output per palette", () => {
		expect(embedExportStyles(SVG, "dark")).not.toBe(
			embedExportStyles(SVG, "default"),
		);
	});

	it("returns unparsable input unchanged", () => {
		expect(embedExportStyles("<svg", "dark")).toBe("<svg");
	});
});

describe("data table colours follow the theme (#449)", () => {
	const css = readFileSync("styles.css", "utf8");
	const expected: Record<string, [string, string, string]> = {
		default: ["#e3e5e8", "#f5f6f8", "#222222"],
		dark: ["#3f3f3f", "#262626", "#dadada"],
		pastel: ["#e6dccd", "#f7efe4", "#3a342d"],
		print: ["#9a9a9a", "#ffffff", "#000000"],
	};

	it("emits header background, alt row and text fills in the export", () => {
		for (const [theme, [head, alt, text]] of Object.entries(expected)) {
			const out = buildExportStyles(theme);
			expect(out).toContain(`.tdsl-table-header-bg{fill:${head}}`);
			expect(out).toContain(`.tdsl-table-row-alt{fill:${alt}}`);
			expect(out).toContain(
				`.tdsl-table-header,.tdsl-table-cell{fill:${text}}`,
			);
		}
	});

	it("mirrors the same colours in the preview CSS", () => {
		for (const [theme, [head, alt, text]] of Object.entries(expected)) {
			const scope =
				theme === "default"
					? ".tdsl-preview[data-tdsl-theme]"
					: `.tdsl-preview[data-tdsl-theme="${theme}"]`;
			expect(css).toContain(
				`${scope} .tdsl-table-header-bg {\n\tfill: ${head};`,
			);
			expect(css).toContain(`${scope} .tdsl-table-row-alt {\n\tfill: ${alt};`);
			expect(css).toContain(`${scope} .tdsl-table-cell {\n\tfill: ${text};`);
		}
	});
});

describe("explicit theme background keeps the table readable (#668)", () => {
	const css = readFileSync("styles.css", "utf8");
	const source =
		'timeline "T" { unit year; range 0..10; } lane "A" as a {} span a 1..5 "X" {}; span a 6..8 "Y" {};';
	const themes = ["default", "dark", "pastel", "print"] as const;

	const render = async (theme: string) => {
		const wasm = await import("@keroway/tdsl-wasm");
		wasm.initSync({
			module: readFileSync("node_modules/@keroway/tdsl-wasm/tdsl_wasm_bg.wasm"),
		});
		const opts = new wasm.JsRenderOptions();
		opts.theme = theme;
		opts.show_table = true;
		return wasm.render_svg_from_source_with_options(source, 0, opts);
	};
	const mount = (svg: string) => {
		const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
		return document.adoptNode(doc.documentElement);
	};
	const reset = () => {
		document.head.replaceChildren();
		document.body.replaceChildren();
		document.body.className = "";
	};

	/** WCAG 2.x contrast ratio of two `#rrggbb` colours. */
	const contrast = (a: string, b: string) => {
		const luminance = (hex: string) => {
			expect(hex).toMatch(/^#[0-9a-f]{6}$/);
			const [r = 0, g = 0, bl = 0] = [1, 3, 5].map((i) => {
				const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
				return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
		};
		const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
		return (hi + 0.05) / (lo + 0.05);
	};
	const cellFill = () => {
		const cell = document.querySelector(".tdsl-table-cell");
		expect(cell).not.toBeNull();
		return getComputedStyle(cell as Element).fill;
	};

	it.each(themes)("%s preview, in either colour scheme", async (theme) => {
		const svg = await render(theme);
		for (const scheme of ["theme-light", "theme-dark"]) {
			reset();
			document.body.className = scheme;
			const style = document.createElement("style");
			style.textContent = css;
			document.head.appendChild(style);
			const host = document.createElement("div");
			host.className = "tdsl-preview";
			host.setAttribute("data-tdsl-theme", theme);
			host.appendChild(mount(svg));
			document.body.appendChild(host);
			const root = document.querySelector(".tdsl-root") as Element;
			expect(
				contrast(getComputedStyle(root).background, cellFill()),
			).toBeGreaterThanOrEqual(4.5);
		}
		reset();
	});

	it.each(themes)("%s export", async (theme) => {
		reset();
		document.body.appendChild(
			mount(embedExportStyles(await render(theme), theme)),
		);
		const bg = document.querySelector(".tdsl-export-bg");
		expect(bg?.previousElementSibling?.tagName).toBe("style");
		expect(
			contrast(bg?.getAttribute("fill") ?? "", cellFill()),
		).toBeGreaterThanOrEqual(4.5);
		reset();
	});

	it("starts the background at the viewBox origin", () => {
		const out = embedExportStyles(
			'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-5 -6 10 10"/>',
			"dark",
		);
		expect(out).toContain('x="-5" y="-6" width="100%" height="100%"');
	});
});

describe("item tooltip wraps long note / link text (#670)", () => {
	// Comments are stripped so a commented-out declaration cannot satisfy it.
	const css = readFileSync("styles.css", "utf8").replace(
		/\/\*[\s\S]*?\*\//g,
		"",
	);
	const start = css.indexOf("\n.tdsl-tooltip {");
	const block = css.slice(start, css.indexOf("}", start));

	it.each([
		"white-space: pre-wrap;",
		"overflow-wrap: anywhere;",
		"width: max-content;",
		"max-width: 280px;",
	])("declares %s", (declaration) => {
		expect(start).toBeGreaterThan(-1);
		expect(block).toContain(declaration);
	});
});
