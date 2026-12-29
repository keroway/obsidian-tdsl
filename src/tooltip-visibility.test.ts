import { describe, expect, it } from "vitest";
import {
	createTooltipVisibility,
	placeTooltip,
	type TooltipTarget,
	tooltipTop,
} from "./tooltip-visibility";

function setup() {
	const log: (TooltipTarget<string> | null)[] = [];
	const v = createTooltipVisibility<string>((t) => log.push(t));
	return { v, last: () => log[log.length - 1] };
}

describe("tooltipTop (#670)", () => {
	it.each([
		["fits below", 188, 212, 80, 300, 212],
		["flips above when cut off", 268, 292, 80, 300, 188],
		["stays inside the top edge", 40, 64, 300, 300, 0],
		["never flips without a bottom", 268, 292, 80, Infinity, 292],
	])("%s", (_name, above, below, height, bottom, expected) => {
		expect(tooltipTop(above, below, height, bottom)).toBe(expected);
	});
});

describe("placeTooltip (#670)", () => {
	const place = (classes: string[], clientX = 110, scrollLeft = 0) => {
		const tooltip = {
			offsetWidth: 120,
			offsetHeight: 80,
			style: { left: "", top: "" },
		};
		const wrapper = {
			getBoundingClientRect: () => ({ left: 10, top: 20 }),
			classList: { contains: (c: string) => classes.includes(c) },
			scrollLeft,
			scrollTop: 0,
			clientWidth: 400,
			clientHeight: 300,
		};
		placeTooltip(
			tooltip as unknown as HTMLElement,
			wrapper as unknown as HTMLElement,
			{ left: clientX, top: 300, bottom: 300 },
			12,
			12,
		);
		return tooltip.style;
	};

	it.each([
		["pulls it back inside the right edge", 405, "280px"],
		["keeps it inside the left edge", -20, "0px"],
		["leaves it alone in the middle", 200, "202px"],
	])("fullscreen preview %s (#804)", (_name, clientX, left) => {
		expect(place(["tdsl-fullscreen-preview"], clientX).left).toBe(left);
	});

	it("keeps the scroll offset and does not clamp inline (#804)", () => {
		expect(place([], 405, 50).left).toBe("457px");
	});

	it("flips above the pointer at the bottom of the fullscreen preview", () => {
		expect(place(["tdsl-fullscreen-preview"])).toEqual({
			left: "112px",
			top: "188px",
		});
	});

	it("stays below the pointer in the scrolling inline preview", () => {
		expect(place([])).toEqual({ left: "112px", top: "292px" });
	});
});

describe("createTooltipVisibility", () => {
	it("is visible while either pointer or focus is active", () => {
		const { v, last } = setup();
		v.setPointer("a", true);
		v.setFocus("a", true);
		v.setPointer("a", false);
		expect(last()).toEqual({ item: "a", source: "focus" });
		v.setFocus("a", false);
		expect(last()).toBeNull();
	});

	it("dismiss hides regardless of state until the next event", () => {
		const { v, last } = setup();
		v.setFocus("a", true);
		v.dismiss();
		expect(last()).toBeNull();
		v.setFocus("a", true);
		expect(last()).toEqual({ item: "a", source: "focus" });
	});

	it("does not reopen an Escape-dismissed focus when another item's hover ends (#571)", () => {
		const { v, last } = setup();
		v.setFocus("a", true);
		v.dismiss();
		v.setPointer("b", true);
		expect(last()).toEqual({ item: "b", source: "pointer" });
		v.setPointer("b", false);
		expect(last()).toBeNull();
		v.setFocus("a", true);
		expect(last()).toEqual({ item: "a", source: "focus" });
	});

	it("restores the focused item when the pointer leaves another item (#349)", () => {
		const { v, last } = setup();
		v.setFocus("a", true);
		v.setPointer("b", true);
		expect(last()).toEqual({ item: "b", source: "pointer" });
		v.setPointer("b", false);
		expect(last()).toEqual({ item: "a", source: "focus" });
	});

	describe("grace period (#364)", () => {
		function graceSetup() {
			const log: (TooltipTarget<string> | null)[] = [];
			let fire: (() => void) | null = null;
			const v = createTooltipVisibility<string>((t) => log.push(t), {
				graceMs: 200,
				setTimer: (fn) => {
					fire = fn;
					return 1;
				},
				clearTimer: () => {
					fire = null;
				},
			});
			return { v, last: () => log[log.length - 1], flush: () => fire?.() };
		}

		it("keeps the tooltip when the pointer moves onto its body", () => {
			const { v, last, flush } = graceSetup();
			v.setPointer("a", true);
			v.setPointer("a", false);
			v.setTooltipHover(true);
			flush();
			expect(last()).toEqual({ item: "a", source: "pointer" });
		});

		it("hides after the grace period when nothing takes over", () => {
			const { v, last, flush } = graceSetup();
			v.setPointer("a", true);
			v.setPointer("a", false);
			expect(last()).toEqual({ item: "a", source: "pointer" });
			flush();
			expect(last()).toBeNull();
		});

		it("hides after the pointer leaves the tooltip body", () => {
			const { v, last, flush } = graceSetup();
			v.setPointer("a", true);
			v.setPointer("a", false);
			v.setTooltipHover(true);
			v.setTooltipHover(false);
			flush();
			expect(last()).toBeNull();
		});

		it("dismiss closes it even while the tooltip body is hovered", () => {
			const { v, last } = graceSetup();
			v.setPointer("a", true);
			v.setPointer("a", false);
			v.setTooltipHover(true);
			v.dismiss();
			expect(last()).toBeNull();
		});
	});

	describe("tooltip hover on a focus-opened tooltip (#372)", () => {
		function focusHover() {
			const s = setup();
			s.v.setFocus("a", true);
			s.v.setTooltipHover(true);
			return s;
		}

		it("stays open after blur while the pointer is on the body", () => {
			const { v, last } = focusHover();
			v.setFocus("a", false);
			expect(last()).toEqual({ item: "a", source: "pointer" });
		});

		it("closes when the pointer leaves the body after blur", () => {
			const { v, last } = focusHover();
			v.setFocus("a", false);
			v.setTooltipHover(false);
			expect(last()).toBeNull();
		});

		it("dismiss closes it", () => {
			const { v, last } = focusHover();
			v.setFocus("a", false);
			v.dismiss();
			expect(last()).toBeNull();
		});

		it("does nothing when no tooltip is open", () => {
			const { v, last } = setup();
			v.setTooltipHover(true);
			expect(last()).toBeUndefined();
		});
	});

	it("ignores a leave from an item that is not the current owner", () => {
		const { v, last } = setup();
		v.setPointer("b", true);
		v.setPointer("a", false);
		expect(last()).toEqual({ item: "b", source: "pointer" });
	});
});
