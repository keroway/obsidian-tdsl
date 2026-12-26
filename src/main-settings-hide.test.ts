import { transformSync } from "esbuild";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mainSource from "./main.ts?raw";
import {
	commitScaleInput,
	DEFAULT_SETTINGS,
	debounce,
	isRecognizedLaneHeightInput,
	parseLaneHeightSetting,
	sanitizeSettings,
	type TdslSettings,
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
	const inputs = new Map<string, (raw: unknown) => unknown>();
	// Dropdown choices and every value written to a control, by setting name.
	const options = new Map<string, string[]>();
	const fieldValues = new Map<string, unknown[]>();
	const notices: string[] = [];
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
			control.setPlaceholder = () => control;
			control.addOptions = (choices: Record<string, string>) => {
				options.set(this.name, Object.keys(choices));
				return control;
			};
			control.setValue = (value: unknown) => {
				fieldValues.set(this.name, [
					...(fieldValues.get(this.name) ?? []),
					value,
				]);
				return control;
			};
			control.onChange = (handler: (raw: unknown) => unknown) => {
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
		Notice: class {
			constructor(message: string) {
				notices.push(message);
			}
		},
		debounce,
		commitScaleInput,
		parseLaneHeightSetting,
		isRecognizedLaneHeightInput,
	};
	const Tab = new Function(...Object.keys(deps), code)(...Object.values(deps));
	const tab = new Tab({}, plugin);
	tab.display();
	const type = (name: string, raw: unknown) => inputs.get(name)?.(raw);
	return { tab, type, saved, plugin, options, fieldValues, notices };
}

describe("TdslSettingTab dropdowns and toggles (#741)", () => {
	it.each([
		["Default theme", "theme", "dark"],
		["Default grid", "grid", "year"],
		["Show event labels by default", "events", true],
		["Default orientation", "orientation", "vertical"],
		["Default layout style", "layoutStyle", "gantt"],
		["Show table by default", "table", true],
		["Show legend by default", "legend", true],
		["Enable pan/zoom", "panZoom", false],
	] as const)("%s writes only `%s` and saves", async (name, key, value) => {
		const t = setup();

		await t.type(name, value);

		expect(t.plugin.settings).toEqual({ ...DEFAULT_SETTINGS, [key]: value });
		expect(t.plugin.saveSettings).toHaveBeenCalledTimes(1);
	});

	it.each([
		["Default theme", "theme"],
		["Default grid", "grid"],
		["Default orientation", "orientation"],
		["Default layout style", "layoutStyle"],
	] as const)("%s offers only values that survive a reload", (name, key) => {
		const choices = (setup().options.get(name) ??
			[]) as TdslSettings[typeof key][];

		expect(choices.length).toBeGreaterThan(1);
		expect(choices.map((v) => sanitizeSettings({ [key]: v })[key])).toEqual(
			choices,
		);
	});
});

describe("TdslSettingTab correcting invalid input (#741)", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it.each([
		["Default scale", "abc", "auto", 'Reset to "auto"'],
		["Default scale", "-2", "auto", 'Reset to "auto"'],
		["Default lane height", "abc", "", 'Reset to "renderer default"'],
		["Default lane height", "12.5", "12", 'Reset to "12"'],
	])("%s rewrites %j to %j and tells the user", (name, raw, field, notice) => {
		const t = setup();

		t.type(name, raw);
		vi.runAllTimers();

		const written = t.fieldValues.get(name) ?? [];
		expect(written[written.length - 1]).toBe(field);
		expect(t.notices).toEqual([expect.stringContaining(notice)]);
		expect(t.notices[0]).toContain(`"${raw}"`);
	});

	it.each([
		["Default scale", "fit"],
		["Default lane height", "90"],
	])("%s leaves the valid input %j alone", (name, raw) => {
		const t = setup();

		t.type(name, raw);
		vi.runAllTimers();

		// The only write is the initial one from display().
		expect(t.fieldValues.get(name)).toHaveLength(1);
		expect(t.notices).toEqual([]);
	});
});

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

describe("TdslSettingTab cancelling pending saves (#104)", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it.each([
		["Default scale", "3"],
		["Default lane height", "90"],
	])("drops the pending save armed by %s", (name, raw) => {
		const t = setup();
		t.type(name, raw);

		t.tab.cancelPendingSaves();
		vi.runAllTimers();

		expect(t.plugin.saveSettings).not.toHaveBeenCalled();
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
