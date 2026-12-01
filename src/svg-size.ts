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

export function nonFiniteSizeError(r: {
	scale: number;
	laneHeight: number;
}): Error {
	return new Error(nonFiniteSizeMessage(r.scale, r.laneHeight));
}

/**
 * Names only the adjustable inputs that were actually set (#549): with
 * `scale` auto (0) the overflow comes from `lane_height`, so telling the user
 * to lower the scale would be misleading.
 */
export function nonFiniteSizeMessage(
	scale: number,
	laneHeight: number,
): string {
	const base = "Rendered SVG has a non-finite size.";
	if (scale > 0 && laneHeight > 0) {
		return `${base} The scale and lane_height values are too large for this timeline; use smaller values.`;
	}
	if (laneHeight > 0) {
		return `${base} The lane_height value is too large for this timeline; use a smaller lane_height.`;
	}
	return `${base} The scale value is too large for this timeline; use a smaller scale.`;
}
