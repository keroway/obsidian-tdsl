import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = resolve("version-bump.mjs");
const manifest = JSON.stringify({ version: "1.1.1", minAppVersion: "1.4.0" });

describe("version-bump.mjs", () => {
	let dir: string;
	const read = (name: string) => readFileSync(join(dir, name), "utf8");
	const run = (versions: string) => {
		writeFileSync(join(dir, "package.json"), '{"version":"1.1.2"}');
		writeFileSync(join(dir, "manifest.json"), manifest);
		writeFileSync(join(dir, "versions.json"), versions);
		return spawnSync(process.execPath, [script], {
			cwd: dir,
			encoding: "utf8",
			env: { ...process.env, npm_package_version: "1.1.2" },
		});
	};

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "version-bump-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("正常なオブジェクトなら両ファイルへ新しい版を書く", () => {
		expect(run('{"1.1.1":"1.4.0"}').status).toBe(0);
		expect(JSON.parse(read("manifest.json")).version).toBe("1.1.2");
		expect(JSON.parse(read("versions.json"))).toEqual({
			"1.1.1": "1.4.0",
			"1.1.2": "1.4.0",
		});
	});

	it.each(["[]", "null", '"1.1.1"', "1", "["])(
		"versions.json が %s なら失敗し、何も書き換えない",
		(versions) => {
			expect(run(versions).status).not.toBe(0);
			expect(read("manifest.json")).toBe(manifest);
			expect(read("versions.json")).toBe(versions);
		},
	);
});
