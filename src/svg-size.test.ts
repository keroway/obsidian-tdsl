import { describe, expect, it } from "vitest";
import { hasNonFiniteRootSize } from "./svg-size";

describe("hasNonFiniteRootSize", () => {
	it("accepts a normal SVG", () => {
		expect(
			hasNonFiniteRootSize(
				'<svg xmlns="http://www.w3.org/2000/svg" width="440" height="120" viewBox="0 0 440 120"></svg>',
			),
		).toBe(false);
	});
	it("accepts percentage / unit sizes", () => {
		expect(hasNonFiniteRootSize('<svg width="100%" viewBox="0 0 10 10">')).toBe(
			false,
		);
	});
	it("rejects inf width", () => {
		expect(hasNonFiniteRootSize('<svg width="inf" height="120">')).toBe(true);
	});
	it("rejects inf viewBox", () => {
		expect(hasNonFiniteRootSize('<svg viewBox="0 0 inf 120">')).toBe(true);
	});
	it("rejects NaN", () => {
		expect(hasNonFiniteRootSize('<svg width="NaN">')).toBe(true);
	});
	it("ignores non-svg input", () => {
		expect(hasNonFiniteRootSize("no svg here")).toBe(false);
	});
});
