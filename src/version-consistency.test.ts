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

	// release.yml はタグ push 後に同じ見出しを要求するので、PR の段階で欠落を止める（#657）。
	it("CHANGELOG.md に manifest.json の version の見出しがある", () => {
		const headings = [
			...readFileSync("CHANGELOG.md", "utf8").matchAll(/^## \[([^\]]+)\]/gm),
		].map((m) => m[1]);
		expect(headings).toContain(manifest.version);
	});

	it("SECURITY.md の対応系列が manifest.json の major.minor を含む", () => {
		const supported = [
			...readFileSync("SECURITY.md", "utf8").matchAll(
				/^\|\s*(\d+\.\d+)\.x\s*\|\s*✓\s*\|/gm,
			),
		].map((m) => m[1]);
		const [major, minor] = (manifest.version as string).split(".");
		expect(supported).toContain(`${major}.${minor}`);
	});

	it("THIRD-PARTY-NOTICES.md の版が package.json の dependencies と一致する", () => {
		const { dependencies } = JSON.parse(
			readFileSync("package.json", "utf8"),
		) as { dependencies: Record<string, string> };
		const notices = Object.fromEntries(
			[
				...readFileSync("THIRD-PARTY-NOTICES.md", "utf8").matchAll(
					/^## (\S+)\n\n- \*\*Version\*\*: (\S+)$/gm,
				),
			].map((m) => [m[1], m[2]]),
		);
		expect(notices).toEqual(dependencies);
	});
});
