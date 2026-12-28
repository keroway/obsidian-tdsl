import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// CLAUDE.md の不変条件「manifest.json / package.json / versions.json のバージョンは常に同期」を
// PR の CI で検査する（release.yml の Verify version consistency はタグ push 後まで発覚しない）。
const readJson = (path: string) =>
	JSON.parse(readFileSync(path, "utf8")) as Record<string, string>;

// 末尾のリンク定義のうち、版を上げるときに手で張り替える 2 件を検査し、不整合なラベルを返す（#688）。
const staleChangelogLinks = (changelog: string, version: string) => {
	const links = new Map(
		[...changelog.matchAll(/^\[([^\]]+)\]: (\S+)$/gm)].map((m) => [m[1], m[2]]),
	);
	const expected = [
		["Unreleased", `v${version}...HEAD`],
		[version, `...v${version}`],
	] as const;
	return expected
		.filter(([label, range]) => !links.get(label)?.endsWith(range))
		.map(([label]) => label);
};

// 見出しだけで本文が空白のみの版は、空のリリースノートになるので欠落と同じに扱う（#780）。
const changelogBody = (changelog: string, version: string) => {
	const section = changelog
		.split(/^(?=## \[)/m)
		.find((s) => s.startsWith(`## [${version}]`));
	return (section ?? "").replace(/^.*/, "").trim();
};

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

	it("CHANGELOG.md の現行版に本文がある", () => {
		const changelog = readFileSync("CHANGELOG.md", "utf8");
		expect(changelogBody(changelog, manifest.version as string)).not.toBe("");
	});

	it("CHANGELOG の本文抽出は空白のみの本文を空とし、次の版の本文を含めない", () => {
		const changelog = (body: string) =>
			`## [1.1.0] - 2026-01-02\n${body}## [1.0.0] - 2026-01-01\n- old\n`;
		for (const blank of ["", "\n\n", " \t\n\t \n"]) {
			expect(changelogBody(changelog(blank), "1.1.0")).toBe("");
		}
		expect(changelogBody(changelog("\n- new\n\n"), "1.1.0")).toBe("- new");
	});

	it("CHANGELOG.md の Unreleased と現行版のリンクが manifest.json の version を指す", () => {
		const changelog = readFileSync("CHANGELOG.md", "utf8");
		expect(
			staleChangelogLinks(changelog, manifest.version as string),
		).toStrictEqual([]);
	});

	it("CHANGELOG のリンク検査は現行版リンクの欠落と Unreleased の旧版参照を検出する", () => {
		const current = [
			"## [1.1.0] - 2026-01-02",
			"[Unreleased]: https://example.com/compare/v1.1.0...HEAD",
			"[1.1.0]: https://example.com/compare/v1.0.0...v1.1.0",
		].join("\n");
		expect(staleChangelogLinks(current, "1.1.0")).toStrictEqual([]);
		expect(
			staleChangelogLinks(current.replace(/^\[1\.1\.0\]: .*$/m, ""), "1.1.0"),
		).toStrictEqual(["1.1.0"]);
		expect(
			staleChangelogLinks(
				current.replace("v1.1.0...HEAD", "v1.0.0...HEAD"),
				"1.1.0",
			),
		).toStrictEqual(["Unreleased"]);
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
