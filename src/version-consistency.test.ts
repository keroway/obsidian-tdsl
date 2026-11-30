import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// CLAUDE.md の不変条件「manifest.json / package.json / versions.json のバージョンは常に同期」を
// PR の CI で検査する（release.yml の Verify version consistency はタグ push 後まで発覚しない）。
const readJson = (path: string) =>
	JSON.parse(readFileSync(path, "utf8")) as Record<string, string>;

describe("version consistency", () => {
	const manifest = readJson("manifest.json");
	const pkg = readJson("package.json");
	const versions = readJson("versions.json");
	const keys = Object.keys(versions);

	it("manifest.json と package.json の version が一致する", () => {
		expect(manifest.version).toBe(pkg.version);
	});

	it("versions.json の最後のキーが manifest.json の version と一致する", () => {
		expect(keys[keys.length - 1]).toBe(manifest.version);
	});

	it("versions.json の最新エントリの値が manifest.json の minAppVersion と一致する", () => {
		expect(versions[manifest.version as string]).toBe(manifest.minAppVersion);
	});
});
