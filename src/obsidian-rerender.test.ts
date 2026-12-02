import { describe, expect, it, vi } from "vitest";
import { rerenderMarkdownPreviewView } from "./obsidian-rerender";

describe("rerenderMarkdownPreviewView", () => {
	it("rerenders Markdown preview views with force=true", () => {
		const rerender = vi.fn();

		expect(
			rerenderMarkdownPreviewView({
				getViewType: () => "markdown",
				previewMode: { rerender },
			}),
		).toBe(true);
		expect(rerender).toHaveBeenCalledWith(true);
	});

	it("ignores non-Markdown views", () => {
		const rerender = vi.fn();

		expect(
			rerenderMarkdownPreviewView({
				getViewType: () => "canvas",
				previewMode: { rerender },
			}),
		).toBe(false);
		expect(rerender).not.toHaveBeenCalled();
	});

	it("returns false instead of throwing when rerender throws (#565)", () => {
		const spy = vi.spyOn(console, "error").mockImplementation(() => {});
		const second = vi.fn();
		const failing = {
			getViewType: () => "markdown",
			previewMode: {
				rerender: () => {
					throw new Error("rerender failed");
				},
			},
		};
		const ok = {
			getViewType: () => "markdown",
			previewMode: { rerender: second },
		};

		const results = [failing, ok].map((v) => rerenderMarkdownPreviewView(v));

		expect(results).toEqual([false, true]);
		expect(second).toHaveBeenCalledWith(true);
		spy.mockRestore();
	});

	it("ignores Markdown views that do not expose previewMode", () => {
		expect(rerenderMarkdownPreviewView({ getViewType: () => "markdown" })).toBe(
			false,
		);
	});
});
