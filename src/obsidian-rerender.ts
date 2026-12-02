export interface MarkdownPreviewViewLike {
	getViewType(): string;
	previewMode?: {
		rerender(force?: boolean): void;
	};
}

/**
 * Re-renders an Obsidian Markdown preview view when the private previewMode API
 * is present. Kept tiny and structural so the settings side effect is testable
 * without booting Obsidian in Vitest.
 */
export function rerenderMarkdownPreviewView(
	view: MarkdownPreviewViewLike,
): boolean {
	if (view.getViewType() !== "markdown" || !view.previewMode) return false;
	try {
		view.previewMode.rerender(true);
	} catch (error) {
		// One failing view must not abort the remaining views; the caller counts
		// `false` as a partial failure and shows its existing notice.
		console.error("Timeline DSL: preview rerender failed", error);
		return false;
	}
	return true;
}
