// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("printing the large-diagram confirmation (#699)", () => {
	// Comments are stripped so a commented-out selector cannot satisfy it.
	const css = readFileSync("styles.css", "utf8").replace(
		/\/\*[\s\S]*?\*\//g,
		"",
	);
	const print = css.slice(css.indexOf("@media print {"));
	const hidden = [...print.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
		.filter(([, , body]) => body.includes("display: none"))
		.flatMap(([, selectors]) => selectors.split(","))
		.map((selector) => selector.trim());

	const preview = document.createElement("div");
	preview.className = "tdsl-preview";
	preview.innerHTML = `
		<div class="tdsl-notice tdsl-notice-info tdsl-large-guard"></div>
		<button class="tdsl-toolbar-button tdsl-large-guard-button"></button>
		<div class="tdsl-notice tdsl-notice-warning"></div>`;
	const isHidden = (query: string) => {
		const element = preview.querySelector(query);
		return hidden.some((selector) => element?.matches(selector));
	};

	it("hides the Render diagram button", () => {
		expect(isHidden("button")).toBe(true);
	});

	it("keeps the explanation", () => {
		expect(isHidden(".tdsl-large-guard")).toBe(false);
	});

	it("still hides other notices", () => {
		expect(isHidden(".tdsl-notice-warning")).toBe(true);
	});

	it("matches the classes main.ts puts on the confirmation", () => {
		const main = readFileSync("src/main.ts", "utf8");
		expect(main).toContain('"tdsl-notice tdsl-notice-info tdsl-large-guard"');
		expect(main).toContain('"tdsl-toolbar-button tdsl-large-guard-button"');
	});
});
