#!/usr/bin/env bash
# 変更ファイル一覧（stdin、1 行 1 パス。`__all__` は「全ジョブ実行」の合図）から、
# CI のどのジョブを起動するかを `name=true|false` で標準出力へ書く。
# .github/workflows/ci.yml の `changes` ジョブが呼び出し、結果を GITHUB_OUTPUT へ流す。
# 分類ルールの検証は src/classify-changes.test.ts。
#
# 未分類のパスは全ジョブを起動する（`*)` の fallback）。新しい種類のファイルを足したとき、
# 分類を足し忘れても検査が黙って飛ばないようにするため（#286）。検査が不要と分かっている
# パスは「ジョブ不要」の分岐へ明示的に列挙する。
set -euo pipefail

test=false
lint=false
typecheck=false
build=false
audit=false
typos=false

all() {
	test=true
	lint=true
	typecheck=true
	build=true
	audit=true
	typos=true
}

while IFS= read -r file || [[ -n "${file}" ]]; do
	[[ -z "${file}" ]] && continue
	case "${file}" in
	# CI 自身・この分類・依存/ツールチェーン定義は、どのジョブにも影響しうる。
	__all__ | .github/workflows/ci.yml | scripts/classify-changes.sh | mise.toml | \
		package.json | pnpm-lock.yaml | pnpm-workspace.yaml)
		all
		;;
	src/*)
		test=true
		lint=true
		typecheck=true
		build=true
		typos=true
		;;
	# 以下の設定・配布物は説明文やコメントを持つので typos も起動する（#687）。
	esbuild.config.mjs)
		lint=true
		build=true
		typos=true
		;;
	vitest.config.ts)
		test=true
		lint=true
		typecheck=true
		typos=true
		;;
	# src/classify-changes.test.ts が型検査の対象を tsc に問い合わせて検査する（#756）。
	tsconfig.json)
		test=true
		lint=true
		typecheck=true
		typos=true
		;;
	# コメントや説明文を持ちうるので typos も起動する（#789）。
	biome.json)
		lint=true
		typos=true
		;;
	# biome.json の vcs.useIgnoreFile により、.gitignore は Biome の検査対象を変える（#691）。
	.gitignore)
		lint=true
		;;
	# 本文は typos の検査対象。他の検査ジョブは不要（#789）。
	LICENSE)
		typos=true
		;;
	# src/version-bump.test.ts がこのスクリプトを子プロセスで実行して版同期を検査する（#622）。
	version-bump.mjs)
		test=true
		lint=true
		typos=true
		;;
	# src/version-consistency.test.ts が両ファイルを直接読んで版の整合を検査する（#514）。
	manifest.json | versions.json)
		test=true
		lint=true
		typos=true
		;;
	# src/export-styles.test.ts が styles.css を直接読んで配色の整合性を検査する（#401）。
	styles.css)
		test=true
		lint=true
		typos=true
		;;
	# ローカルフック設定・just タスク。biome の対象外だが lint ジョブの設定面と地続き。
	lefthook.yml | justfile)
		lint=true
		typos=true
		;;
	# 運用スクリプト・その他の workflow / .github 配下。専用のジョブは無く、
	# workflow-lint / gitleaks が別 workflow で常時走るので、ここでは typos だけ。
	scripts/* | .github/*)
		typos=true
		;;
	# src/version-consistency.test.ts がこれらを直接読んで版の追従を検査する（#630、#657）。
	CHANGELOG.md | SECURITY.md | THIRD-PARTY-NOTICES.md)
		test=true
		typos=true
		;;
	# src/readme-examples.test.ts が両 README の tdsl 例を同梱 WASM で検査する（#692）。
	README.md | README.ja.md)
		test=true
		typos=true
		;;
	# src/screenshots-examples.test.ts が撮影ガイドの tdsl 例を同梱 WASM で検査する（#791）。
	docs/screenshots.md)
		test=true
		typos=true
		;;
	*.md | _typos.toml)
		typos=true
		;;
	# 検査ジョブの対象になく、起動する必要が無いと確認済みのパス。
	.claude/* | plans/* | docs/* | .editorconfig)
		;;
	*)
		all
		;;
	esac
done

echo "test=${test}"
echo "lint=${lint}"
echo "typecheck=${typecheck}"
echo "build=${build}"
echo "audit=${audit}"
echo "typos=${typos}"
