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
	const tab = { cancelPendingSaves: vi.fn(), refresh: vi.fn() };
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
		TdslSettingTab: class {
			cancelPendingSaves = tab.cancelPendingSaves;
			refresh = tab.refresh;
		},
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
		tab,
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

describe("TimelineDslPlugin when data.json changes externally (#700)", () => {
	const stored = (grid: string) => ({ ...DEFAULT_SETTINGS, grid });

	it("reloads, refreshes the tab and previews, and does not save", async () => {
		const loadData = vi.fn(async () => stored("year"));
		const t = setup(loadData);
		await t.plugin.onload();
		loadData.mockResolvedValue(stored("month"));

		await t.plugin.onExternalSettingsChange();

		expect(t.plugin.settings.grid).toBe("month");
		expect(t.tab.cancelPendingSaves).toHaveBeenCalled();
		expect(t.tab.refresh).toHaveBeenCalledTimes(1);
		expect(t.iterateAllLeaves).toHaveBeenCalledTimes(1);
		expect(t.saveData).not.toHaveBeenCalled();
	});

	it("cancels pending saves before the reload resolves", async () => {
		const loadData = vi.fn(async () => stored("year"));
		const t = setup(loadData);
		await t.plugin.onload();
		loadData.mockReturnValue(new Promise(() => {}));

		void t.plugin.onExternalSettingsChange();

		expect(t.tab.cancelPendingSaves).toHaveBeenCalledTimes(1);
	});

	it("keeps the previous settings and file when the reload fails", async () => {
		const loadData = vi.fn(async () => stored("year"));
		const t = setup(loadData);
		await t.plugin.onload();
		const error = new Error("partial sync");
		loadData.mockRejectedValue(error);

		await t.plugin.onExternalSettingsChange();
		await t.plugin.saveSettings();

		expect(t.plugin.settings.grid).toBe("year");
		expect(t.logError).toHaveBeenCalledWith("reload settings", error);
		expect(t.saveData).not.toHaveBeenCalled();
	});

	it("keeps the previous settings when there is no data", async () => {
		const loadData = vi.fn(async (): Promise<unknown> => stored("year"));
		const t = setup(loadData);
		await t.plugin.onload();
		loadData.mockResolvedValue(null);

		await t.plugin.onExternalSettingsChange();

		expect(t.plugin.settings.grid).toBe("year");
		expect(t.saveData).not.toHaveBeenCalled();
	});

	it("saves again once a later reload succeeds", async () => {
		const loadData = vi.fn(async () => stored("year"));
		loadData.mockRejectedValueOnce(new Error("broken data.json"));
		const t = setup(loadData);
		await t.plugin.onload();

		await t.plugin.onExternalSettingsChange();
		await t.plugin.saveSettings();

		expect(t.saveData).toHaveBeenCalledTimes(1);
	});
});

describe("TimelineDslPlugin unload (#104)", () => {
	it("cancels the settings tab's pending saves", async () => {
		const t = setup(async () => null);
		await t.plugin.onload();

		t.plugin.onunload();

		expect(t.tab.cancelPendingSaves).toHaveBeenCalledTimes(1);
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
