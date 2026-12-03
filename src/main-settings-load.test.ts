import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import mainSource from "./main.ts?raw";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./utils";

/**
 * `TimelineDslPlugin` lives in `src/main.ts`, which cannot be imported in a unit
 * test. Slice the class out of the source and inject its free dependencies
 * (same technique as `main-preview-unload.test.ts`).
 */
function setup(loadData: () => Promise<unknown>) {
	const classSource = mainSource
		.slice(
			mainSource.indexOf("export default class TimelineDslPlugin"),
			mainSource.indexOf("class TdslSettingTab"),
		)
		.replace("export default ", "");
	const { code } = transformSync(`${classSource}\nreturn TimelineDslPlugin;`, {
		loader: "ts",
		target: "es2022",
	});

	const saveData = vi.fn(async () => {});
	const iterateAllLeaves = vi.fn();
	const registrations = {
		addSettingTab: vi.fn(),
		registerMarkdownCodeBlockProcessor: vi.fn(),
		registerEditorExtension: vi.fn(),
		addCommand: vi.fn(),
	};
	class FakePlugin {
		app = { workspace: { iterateAllLeaves } };
		loadData = loadData;
		saveData = saveData;
		addSettingTab = registrations.addSettingTab;
		registerMarkdownCodeBlockProcessor =
			registrations.registerMarkdownCodeBlockProcessor;
		registerEditorExtension = registrations.registerEditorExtension;
		addCommand = registrations.addCommand;
	}
	const notice = vi.fn();
	const logError = vi.fn();
	const deps = {
		Plugin: FakePlugin,
		DEFAULT_SETTINGS,
		sanitizeSettings,
		logError,
		Notice: class {
			constructor(message: string) {
				notice(message);
			}
		},
		TdslSettingTab: class {},
		tdslEditorHighlight: [],
		rerenderMarkdownPreviewView: () => false,
	};
	const Plugin = new Function(...Object.keys(deps), code)(
		...Object.values(deps),
	);
	return {
		plugin: new Plugin(),
		registrations,
		saveData,
		iterateAllLeaves,
		notice,
		logError,
	};
}

function expectAllRegistered(
	registrations: ReturnType<typeof setup>["registrations"],
) {
	expect(registrations.addSettingTab).toHaveBeenCalledTimes(1);
	expect(
		registrations.registerMarkdownCodeBlockProcessor,
	).toHaveBeenCalledTimes(1);
	expect(registrations.registerEditorExtension).toHaveBeenCalledTimes(1);
	expect(registrations.addCommand).toHaveBeenCalledTimes(3);
}

describe("TimelineDslPlugin startup when settings load (#602)", () => {
	it("registers everything and saves normally when nothing is stored", async () => {
		const t = setup(async () => null);

		await t.plugin.onload();
		await t.plugin.saveSettings();

		expectAllRegistered(t.registrations);
		expect(t.saveData).toHaveBeenCalledTimes(1);
		expect(t.notice).not.toHaveBeenCalled();
	});

	it("registers everything with defaults and reports a rejected load", async () => {
		const error = new Error("broken data.json");
		const t = setup(() => Promise.reject(error));

		await t.plugin.onload();

		expectAllRegistered(t.registrations);
		expect(t.plugin.settings).toEqual(DEFAULT_SETTINGS);
		expect(t.logError).toHaveBeenCalledWith("load settings", error);
		expect(t.notice).toHaveBeenCalledTimes(1);
	});

	it("does not overwrite stored settings after a rejected load", async () => {
		const t = setup(() => Promise.reject(new Error("broken data.json")));
		await t.plugin.onload();

		await t.plugin.saveSettings();

		expect(t.saveData).not.toHaveBeenCalled();
		expect(t.notice).toHaveBeenLastCalledWith(
			expect.stringContaining("not saved"),
		);
		// Open previews still pick up the in-session change.
		expect(t.iterateAllLeaves).toHaveBeenCalledTimes(1);
	});

	it("does not claim a save when a preview cannot refresh", async () => {
		const t = setup(() => Promise.reject(new Error("broken data.json")));
		t.iterateAllLeaves.mockImplementation((visit) => {
			visit({ view: { getViewType: () => "markdown" } });
		});
		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});
		await t.plugin.onload();

		await t.plugin.saveSettings();

		expect(t.notice).toHaveBeenLastCalledWith(
			expect.stringContaining("could not refresh"),
		);
		expect(t.notice).not.toHaveBeenCalledWith(
			expect.stringContaining("settings saved"),
		);
		consoleError.mockRestore();
	});
});

describe("TimelineDslPlugin when saving settings fails (#608)", () => {
	it("reports the failure and still re-renders open previews", async () => {
		const error = new Error("write failed");
		const t = setup(async () => null);
		t.saveData.mockRejectedValue(error);
		await t.plugin.onload();

		await t.plugin.saveSettings();

		expect(t.logError).toHaveBeenCalledWith("save settings", error);
		expect(t.notice).toHaveBeenCalledWith(
			"Timeline DSL: Could not save settings.",
		);
		expect(t.iterateAllLeaves).toHaveBeenCalledTimes(1);
	});
});
