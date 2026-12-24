# wakame-factory

T3 Code × GitHub 上で動かす、スキルベースのソフトウェア開発オーケストレーションキット。

1本の常駐 **司令塔スレッド（`wakame-factory`）** がユーザーと対話し、GitHub Issue の選定・起票から、トップレベル worktree スレッドでの並列実装、別モデルによる独立検収、低リスク PR の自動マージおよび高リスク PR の4段出荷判定書提示までを束ねます。

全体設計は [docs/architecture.md](docs/architecture.md) を参照してください。

## 構成（依存ゼロ・Markdown のみ）

- [skills/wakame-factory/SKILL.md](skills/wakame-factory/SKILL.md) — 入口となるスキル。常駐の司令塔（引き継ぎ・Issue選定・衝突回避・スレッド起動・自動マージ判断・見回り）
  - [models.md](skills/wakame-factory/models.md) — ロール別モデル選択・推論レベル・複数プロバイダ並列レビュー／検収・フォールバックの標準ルール
  - [roles/define-promise.md](skills/wakame-factory/roles/define-promise.md) — 対話で要求・要件・受け入れ条件・受け入れるトレードオフ・対象外・壊れてはいけないことを固めて GitHub Issue を起票
  - [roles/issue-owner.md](skills/wakame-factory/roles/issue-owner.md) — 1 Issue を担当する実装スレッド（隔離 worktree・サブエージェント＆複数プロバイダ内部レビュー・PR 作成＆CI 監視）
- [skills/break-and-verify/SKILL.md](skills/break-and-verify/SKILL.md) — PR マージ直前の独立検収（隔離 worktree・Issue 直読み・複数プロバイダ並列プローブ＆コードレビュー・実機 Before/After 採取・4段出荷判定書 HTML 生成）。`/break-and-verify <PR番号>` で単独でも使える
- [docs/architecture.md](docs/architecture.md) — 全体設計・スイムレーン・運用ルール・拡張方針

## 前提ツール

- T3 Code
- `gh` CLI ＋ `gh extension install github/gh-pr-artifact`（出荷判定書 HTML を GitHub PR の Artifacts タブへ公開）

## 導入

- **スキル**：`skills/` 直下の2つを `~/.claude/skills/` へ symlink する（dotfiles の `installer.sh` が行う）。対象リポジトリへはコピーしない。
- **対象リポジトリの `AGENTS.md`**：公式チェックのコマンド、変更リスクの区分（低リスク領域と人間決裁が必要な領域）、保護ゲートにあたるファイル、アプリの確認方法を書く。**リスク区分の記載がないリポジトリでは自動マージしない。**

## 使い方（T3 Code）

1. 対象リポジトリで T3 Code スレッドを1本立て、`/wakame-factory` で司令塔にする（自動では起動しない）。
2. やりたいことを話して Issue を切る（または GitHub 上に直接 Issue を起票しておく）。
3. 司令塔が依存と衝突を見て実装担当スレッド（`t3_thread_launch`）を起動し、PR 作成後に別モデルで独立検収を実行する。
4. 検収通過後、出荷判定書 HTML が `gh pr-artifact publish --commit <HEAD_SHA>` で PR の Artifacts タブへ公開される。低リスク PR は `--match-head-commit` で自動マージされ、高リスク・判断点ありの PR は T3 Code 上に `html_render` で表示されて人間が決裁する。
