/**
 * Detects a rendered SVG whose root dimensions are not finite (#545).
 * A finite `scale` can still overflow once multiplied by the year range,
 * leaving `width="inf"` / `viewBox="0 0 inf 120"` that no viewer can display.
 */
export function hasNonFiniteRootSize(svg: string): boolean {
	const tag = /<svg\b[^>]*>/.exec(svg)?.[0];
	if (!tag) return false;
	for (const name of ["width", "height", "viewBox"]) {
		const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
		if (!m) continue;
		const nums = m[1]
			.trim()
			.split(/[\s,]+/)
			.filter((s) => s !== "" && s !== "auto")
			.map((s) => Number.parseFloat(s));
		if (nums.some((n) => !Number.isFinite(n))) return true;
	}
	return false;
}

export const NON_FINITE_SIZE_MESSAGE =
	"Rendered SVG has a non-finite size. The scale value is too large for this timeline; use a smaller scale.";
