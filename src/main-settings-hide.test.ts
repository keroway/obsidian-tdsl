import { transformSync } from "esbuild";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mainSource from "./main.ts?raw";
import {
	commitScaleInput,
	DEFAULT_SETTINGS,
	debounce,
	isRecognizedLaneHeightInput,
	parseLaneHeightSetting,
} from "./utils";

/**
 * `TdslSettingTab` lives in `src/main.ts`, which cannot be imported in a unit
 * test. Slice the class out of the source and inject its free dependencies
 * (same technique as `main-settings-load.test.ts`).
 */
function setup() {
	const classSource = mainSource.slice(
		mainSource.indexOf("class TdslSettingTab"),
		mainSource.indexOf("class TemplateSuggestModal"),
	);
	const { code } = transformSync(`${classSource}\nreturn TdslSettingTab;`, {
		loader: "ts",
		target: "es2022",
	});

	// onChange handlers of the text / dropdown / toggle controls, by setting name.
	const inputs = new Map<string, (raw: string) => unknown>();
	class FakeSetting {
		private name = "";
		setName(name: string) {
			this.name = name;
			return this;
		}
		setDesc() {
			return this;
		}
		private add(build: (control: unknown) => void) {
			const control: Record<string, unknown> = {};
			for (const method of ["addOptions", "setPlaceholder", "setValue"]) {
				control[method] = () => control;
			}
			control.onChange = (handler: (raw: string) => unknown) => {
				inputs.set(this.name, handler);
				return control;
			};
			build(control);
			return this;
		}
		addText(build: (control: unknown) => void) {
			return this.add(build);
		}
		addDropdown(build: (control: unknown) => void) {
			return this.add(build);
		}
		addToggle(build: (control: unknown) => void) {
			return this.add(build);
		}
	}
	class FakePluginSettingTab {
		containerEl = { empty() {}, createEl() {} };
		hide() {}
	}

	const saved: { scale: unknown; laneHeight: number }[] = [];
	const plugin = {
		settings: { ...DEFAULT_SETTINGS },
		saveSettings: vi.fn(async () => {
			const { scale, laneHeight } = plugin.settings;
			saved.push({ scale, laneHeight });
		}),
	};
	const deps = {
		PluginSettingTab: FakePluginSettingTab,
		Setting: FakeSetting,
		Notice: class {},
		debounce,
		commitScaleInput,
		parseLaneHeightSetting,
		isRecognizedLaneHeightInput,
	};
	const Tab = new Function(...Object.keys(deps), code)(...Object.values(deps));
	const tab = new Tab({}, plugin);
	tab.display();
	const type = (name: string, raw: string) => inputs.get(name)?.(raw);
	return { tab, type, saved };
}

describe("TdslSettingTab closing with uncommitted input (#614)", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it.each([
		["scale only", [["Default scale", "3"]], { scale: 3, laneHeight: 0 }],
		[
			"lane height only",
			[["Default lane height", "90"]],
			{ scale: "auto", laneHeight: 90 },
		],
		[
			"lane height then scale",
			[
				["Default lane height", "90"],
				["Default scale", "3"],
			],
			{ scale: 3, laneHeight: 90 },
		],
		[
			"scale then lane height",
			[
				["Default scale", "3"],
				["Default lane height", "90"],
			],
			{ scale: 3, laneHeight: 90 },
		],
	])("saves once with the final values: %s", (_label, edits, expected) => {
		const t = setup();
		for (const [name, raw] of edits) t.type(name, raw);

		t.tab.hide();
		vi.runAllTimers();

		expect(t.saved).toEqual([expected]);
	});
});

describe("TdslSettingTab refresh after an external change (#700)", () => {
	it("redraws only while the tab is on screen", () => {
		const t = setup();
		const display = vi.spyOn(t.tab, "display");

		t.tab.refresh();
		expect(display).toHaveBeenCalledTimes(1);

		t.tab.hide();
		t.tab.refresh();
		expect(display).toHaveBeenCalledTimes(1);
	});
});
