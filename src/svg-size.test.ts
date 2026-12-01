import { describe, expect, it } from "vitest";
import { hasNonFiniteRootSize, nonFiniteSizeMessage } from "./svg-size";

describe("nonFiniteSizeMessage", () => {
	it("points at scale when only scale is set", () => {
		const m = nonFiniteSizeMessage(1e308, 0);
		expect(m).toContain("smaller scale");
		expect(m).not.toContain("lane_height");
	});
	it("points at lane_height when scale is auto (#549)", () => {
		const m = nonFiniteSizeMessage(0, 1e308);
		expect(m).toContain("lane_height");
		expect(m).not.toContain("smaller scale");
	});
	it("names both when both are set", () => {
		const m = nonFiniteSizeMessage(1e308, 1e308);
		expect(m).toContain("scale and lane_height");
	});
});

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
