import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
const targetVersion = process.env.npm_package_version ?? packageJson.version;

if (typeof targetVersion !== "string" || targetVersion.length === 0) {
	throw new Error(
		"Unable to determine target version from npm_package_version or package.json",
	);
}

// Read and validate every input before the first write, so a bad file never
// leaves manifest.json and versions.json out of sync.
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const versions = JSON.parse(readFileSync("versions.json", "utf8"));
const { minAppVersion } = manifest;

if (typeof minAppVersion !== "string" || minAppVersion.length === 0) {
	throw new Error("manifest.json must define minAppVersion");
}

if (
	typeof versions !== "object" ||
	versions === null ||
	Array.isArray(versions)
) {
	throw new Error("versions.json must be a JSON object keyed by version");
}

manifest.version = targetVersion;
versions[targetVersion] = minAppVersion;
writeFileSync("manifest.json", `${JSON.stringify(manifest, null, "\t")}\n`);
writeFileSync("versions.json", `${JSON.stringify(versions, null, "\t")}\n`);
